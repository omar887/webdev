// search_scripts.js
// All SQL for search lives here (repository convention: Database_scripts/*_scripts.js).
// The derived index is `search_documents` (see migrations/0002_search.sql).

const crypto = require("crypto");
const { pool } = require("../db");
const { isEmbeddingConfigured, embedQuery, toPgVector } = require("./search_embeddings_client");

const CANDIDATE_CAP = 1000;
const VECTOR_CANDIDATE_CAP = 200;
const RRF_K = 60;

const MODES = Object.freeze(["lexical", "hybrid", "semantic"]);

const CONTENT_TYPES = Object.freeze({
  posts: ["post"],
  comments: ["comment"],
  communities: ["community"],
  users: ["user"],
  all: ["post", "comment", "community", "user"],
});

const SORTS = Object.freeze(["relevance", "hot", "top", "new", "comments"]);

const TIMEFRAMES = Object.freeze({
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
  month: 2_592_000_000,
  year: 31_536_000_000,
  all: null,
});

// Reddit's documented field operators. Ours maps subreddit: to our `community` table.
const FIELD_OPERATORS = new Set([
  "subreddit", "community", "author", "user", "flair",
  "site", "domain", "self", "title", "selftext", "url",
]);

// Fixed Learning-to-Rank-lite weights: relevance dominates, engagement and recency break ties.
// They sum to 1 and are applied to percentile-normalised features, so they are scale-free.
const WEIGHTS = Object.freeze({
  relevance: 0.6,
  votes: 0.15,
  comments: 0.1,
  recency: 0.15,
});

class SearchInputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "SearchInputError";
    this.status = status;
  }
}

function escapeLike(str) {
  return String(str ?? "").replace(/[\\%_]/g, "\\$&");
}

function escapeRegex(str) {
  return String(str ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeHost(raw) {
  let host = String(raw ?? "").trim().toLowerCase();
  if (!host) return "";
  host = host.replace(/^https?:\/\//, "");
  host = host.split(/[/?#:]/)[0];
  host = host.replace(/^\.+|\.+$/g, "");
  return host;
}

function buildSiteRegex(raw) {
  const host = normalizeHost(raw);
  if (!host) return null;
  return `^https?://([^/]*\\.)?${escapeRegex(host)}(/|:|$)`;
}

function cursorFingerprint(parsed) {
  const key = JSON.stringify({
    q: parsed.raw || "",
    type: parsed.type,
    sort: parsed.sort,
    t: parsed.timeframe,
    community: parsed.filters.community ?? null,
    author: parsed.filters.author ?? null,
    nsfw: typeof parsed.filters.nsfw === "boolean" ? parsed.filters.nsfw : null,
    mode: parsed.mode || "lexical",
  });
  return crypto.createHash("sha256").update(key, "utf8").digest("hex").slice(0, 12);
}

function parseSearchQuery(raw = {}) {
  const source = String(raw.q ?? "").slice(0, 256);
  const filters = {};

  const text = source
    .replace(/([a-zA-Z_]+):(?:"([^"]*)"|'([^']*)'|(\S+))/g, (match, key, doubleQuoted, singleQuoted, bare) => {
      const name = key.toLowerCase();
      if (!FIELD_OPERATORS.has(name)) return match;
      const value = (doubleQuoted ?? singleQuoted ?? bare ?? "").trim();
      if (!value) return " ";

      switch (name) {
        case "subreddit":
        case "community":
          filters.community = value;
          break;
        case "author":
        case "user":
          filters.author = value;
          break;
        case "flair":
          filters.flair = value;
          break;
        case "site":
        case "domain":
          filters.site = normalizeHost(value);
          break;
        case "self":
          filters.self = value.toLowerCase() === "true";
          break;
        case "title":
          filters.title = value;
          break;
        case "selftext":
          filters.body = value;
          break;
        case "url":
          filters.url = value;
          break;
        default:
          return match;
      }
      return " ";
    })
    // Reddit's boolean operators are upper-case; Postgres websearch_to_tsquery wants OR / -term (no space after '-').
    .replace(/\bNOT\s+("([^"]*)"|(\S+))/g, (match, token) => `-${token}`)
    .replace(/\bAND\b/g, " ")
    .replace(/\bOR\b/g, " or ")
    .replace(/\s+/g, " ")
    .trim();

  if (raw.community) filters.community = String(raw.community);
  if (raw.author) filters.author = String(raw.author);
  if (raw.nsfw !== undefined) filters.nsfw = String(raw.nsfw) === "true";

  const type = raw.type ? String(raw.type) : "posts";
  if (!CONTENT_TYPES[type]) {
    throw new SearchInputError(`type must be one of ${Object.keys(CONTENT_TYPES).join(", ")}`);
  }

  const sort = raw.sort ? String(raw.sort) : "relevance";
  if (!SORTS.includes(sort)) {
    throw new SearchInputError(`sort must be one of ${SORTS.join(", ")}`);
  }

  const timeframe = raw.t ? String(raw.t) : "all";
  if (!(timeframe in TIMEFRAMES)) {
    throw new SearchInputError(`t must be one of ${Object.keys(TIMEFRAMES).join(", ")}`);
  }

  const mode = raw.mode ? String(raw.mode).toLowerCase() : "lexical";
  if (!MODES.includes(mode)) {
    throw new SearchInputError(`mode must be one of ${MODES.join(", ")}`);
  }

  const limit = raw.limit === undefined ? 25 : Number(raw.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new SearchInputError("limit must be an integer between 1 and 50");
  }

  if (!text && Object.keys(filters).length === 0) {
    throw new SearchInputError("Query is required");
  }

  return { raw: source, text, filters, type, sort, timeframe, mode, limit };
}

function encodeCursor(sortKey, docId, fingerprint = null, relaxed = false) {
  const payload = { k: sortKey, i: docId };
  if (fingerprint) payload.f = fingerprint;
  if (relaxed) payload.r = true;
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeCursor(cursor, expectedFingerprint = null) {
  if (!cursor) return { sortKey: null, docId: null, relaxed: false };
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(String(cursor), "base64url").toString("utf8"));
  } catch {
    throw new SearchInputError("Invalid cursor");
  }
  const sortKey = Number(parsed?.k);
  if (!Number.isFinite(sortKey) || typeof parsed?.i !== "string") {
    throw new SearchInputError("Invalid cursor");
  }
  if (expectedFingerprint && parsed.f && parsed.f !== expectedFingerprint) {
    throw new SearchInputError("Invalid cursor");
  }
  if (expectedFingerprint && !parsed.f) {
    throw new SearchInputError("Invalid cursor");
  }
  return { sortKey, docId: parsed.i, relaxed: Boolean(parsed.r) };
}

// ts_headline output is plain text containing our two marker tags. Escape it, then restore
// only the markers so a post body cannot inject HTML into the search page.
function formatSnippet(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/&lt;mark&gt;/g, "<mark>")
    .replace(/&lt;\/mark&gt;/g, "</mark>");
}

function rankerName() {
  return String(process.env.SEARCH_RANKER || "native").toLowerCase() === "bm25" ? "bm25" : "native";
}

function buildSearchSql({ ranker, relaxed, hasText, sort }) {
  const tsqueryExpr = relaxed
    ? "replace(plainto_tsquery('english', $1)::text, ' & ', ' | ')::tsquery"
    : "websearch_to_tsquery('english', $1)";

  // BM25 needs the raw text (to_tsvector), native ranking uses the parsed tsquery.
  // Users and communities also score on prefix/trigram similarity so typos & partial names work.
  const baseRankExpr =
    ranker === "bm25"
      ? "-(d.tsv <@> to_bm25query(to_tsvector('english', $1), 'search_documents_bm25'))"
      : "ts_rank_cd('{0.1,0.2,0.4,1.0}'::float4[], d.tsv, q.tsq, 32)";

  const rankExpr = hasText
    ? `GREATEST(${baseRankExpr}, CASE WHEN d.doc_type IN ('user', 'community') AND d.title IS NOT NULL THEN similarity(d.title, $1)::double precision ELSE 0::double precision END)`
    : baseRankExpr;

  const matchExpr = hasText
    ? `(d.tsv @@ q.tsq OR (d.doc_type IN ('user', 'community') AND d.title IS NOT NULL AND (starts_with(lower(d.title), lower($1)) OR d.title % $1)))`
    : "TRUE";

  const retrievalOrder =
    sort === "hot" ? "d.hot_score DESC, d.doc_id DESC"
    : sort === "top" ? "d.score DESC, d.doc_id DESC"
    : sort === "new" ? "d.created_at DESC, d.doc_id DESC"
    : sort === "comments" ? "d.comment_count DESC, d.doc_id DESC"
    : hasText ? "text_rank DESC, d.doc_id DESC"
    : "d.hot_score DESC, d.doc_id DESC";

  const sortKeyExpr =
    sort === "hot" ? "f.hot_score"
    : sort === "top" ? "f.score::double precision"
    : sort === "new" ? "extract(epoch FROM f.created_at)"
    : sort === "comments" ? "f.comment_count::double precision"
    : hasText
      ? `${WEIGHTS.relevance} * f.rel_norm
       + ${WEIGHTS.votes} * f.votes_pct
       + ${WEIGHTS.comments} * f.comments_pct
       + ${WEIGHTS.recency} * f.recency_pct`
      : `${WEIGHTS.votes} * f.votes_pct
       + ${WEIGHTS.comments} * f.comments_pct
       + ${WEIGHTS.recency} * f.recency_pct`;

  return `
WITH q AS (
    SELECT ${tsqueryExpr} AS tsq
),
matched AS (
    SELECT d.*, ${rankExpr} AS text_rank
      FROM search_documents d, q
     WHERE ${matchExpr}
       AND d.doc_type = ANY($2::text[])
       AND ($3::text IS NULL OR lower(d.community_name) = lower($3))
       AND ($4::text IS NULL OR lower(d.author_name) = lower($4))
       AND ($5::timestamptz IS NULL OR d.created_at >= $5)
       AND ($6::boolean IS NULL OR d.is_nsfw = $6)
       AND ($7::text IS NULL OR d.title ILIKE '%' || $7 || '%' ESCAPE '\\')
       AND ($8::text IS NULL OR d.body ILIKE '%' || $8 || '%' ESCAPE '\\')
       AND ($9::text IS NULL OR (d.url IS NOT NULL AND d.url ILIKE '%' || $9 || '%' ESCAPE '\\'))
       AND ($10::text IS NULL OR d.flair ILIKE '%' || $10 || '%' ESCAPE '\\')
       AND ($11::boolean IS NULL
            OR ($11 = true AND d.url IS NULL)
            OR ($11 = false AND d.url IS NOT NULL))
       AND ($12::text IS NULL OR (d.url IS NOT NULL AND d.url ~* $12))
     ORDER BY ${retrievalOrder}
     LIMIT ${CANDIDATE_CAP}
),
featured AS (
    SELECT m.*,
           COALESCE(m.text_rank / NULLIF(max(m.text_rank) OVER (), 0), 0) AS rel_norm,
           percent_rank() OVER (ORDER BY m.score) AS votes_pct,
           percent_rank() OVER (ORDER BY m.comment_count) AS comments_pct,
           percent_rank() OVER (ORDER BY m.created_at) AS recency_pct
      FROM matched m
),
scored AS (
    SELECT f.*, ${sortKeyExpr} AS sort_key
      FROM featured f
)
SELECT s.doc_type, s.doc_id, s.post_id, s.community_id, s.community_name,
       s.author_id, s.author_name, s.title, s.body, s.url, s.flair,
       s.score, s.comment_count, s.hot_score, s.created_at, s.is_nsfw,
       s.sort_key,
       CASE WHEN s.doc_type = 'community'
            THEN ts_headline('english', coalesce(s.body, s.title, ''), (SELECT tsq FROM q),
                             'StartSel=<mark>,StopSel=</mark>,MaxWords=30,MinWords=8,ShortWord=3')
            WHEN s.doc_type = 'user'
            THEN coalesce(s.title, s.author_name, '')
            WHEN s.doc_type = 'post'
            THEN ts_headline('english', coalesce(nullif(s.body, ''), s.title, ''), (SELECT tsq FROM q),
                             'StartSel=<mark>,StopSel=</mark>,MaxWords=35,MinWords=10,ShortWord=3')
            ELSE ts_headline('english', coalesce(s.body, ''), (SELECT tsq FROM q),
                             'StartSel=<mark>,StopSel=</mark>,MaxWords=35,MinWords=10,ShortWord=3')
       END AS snippet
  FROM scored s
 WHERE ($13::double precision IS NULL
        OR (s.sort_key, s.doc_id) < ($13::double precision, $14::text))
 ORDER BY s.sort_key DESC, s.doc_id DESC
 LIMIT $15::int;
`;
}

// Unified 768-dim vector search over shared `post_embeddings` (owned with origin/rabbitmq)
// and `community_embeddings`. Users are intentionally excluded (lexical + trigram only).
// Both branches join `search_documents` so private/restricted communities stay hidden.
const VECTOR_SEARCH_SQL = `
WITH candidates AS (
    SELECT d.doc_type, d.doc_id, d.post_id, d.community_id, d.community_name,
           d.author_id, d.author_name, d.title, d.body, d.url, d.flair,
           d.score, d.comment_count, d.hot_score, d.created_at, d.is_nsfw,
           (pe.embedding <=> $1::vector)::double precision AS dist
      FROM post_embeddings pe
      JOIN search_documents d
        ON d.doc_type = 'post' AND d.doc_id = pe.post_id::text
     WHERE d.doc_type = ANY($2::text[])
    UNION ALL
    SELECT d.doc_type, d.doc_id, d.post_id, d.community_id, d.community_name,
           d.author_id, d.author_name, d.title, d.body, d.url, d.flair,
           d.score, d.comment_count, d.hot_score, d.created_at, d.is_nsfw,
           (ce.embedding <=> $1::vector)::double precision AS dist
      FROM community_embeddings ce
      JOIN search_documents d
        ON d.doc_type = 'community' AND d.doc_id = ce.community_id::text
     WHERE d.doc_type = ANY($2::text[])
)
SELECT c.doc_type, c.doc_id, c.post_id, c.community_id, c.community_name,
       c.author_id, c.author_name, c.title, c.body, c.url, c.flair,
       c.score, c.comment_count, c.hot_score, c.created_at, c.is_nsfw,
       (1.0 - c.dist)::double precision AS sort_key,
       CASE WHEN c.doc_type = 'community'
            THEN coalesce(c.body, c.title, '')
            WHEN c.doc_type = 'post'
            THEN coalesce(nullif(c.body, ''), c.title, '')
            ELSE coalesce(c.body, '')
       END AS snippet
  FROM candidates c
 WHERE ($3::text IS NULL OR lower(c.community_name) = lower($3))
   AND ($4::text IS NULL OR lower(c.author_name) = lower($4))
   AND ($5::timestamptz IS NULL OR c.created_at >= $5)
   AND ($6::boolean IS NULL OR c.is_nsfw = $6)
   AND ($7::text IS NULL OR c.title ILIKE '%' || $7 || '%' ESCAPE '\\')
   AND ($8::text IS NULL OR c.body ILIKE '%' || $8 || '%' ESCAPE '\\')
   AND ($9::text IS NULL OR (c.url IS NOT NULL AND c.url ILIKE '%' || $9 || '%' ESCAPE '\\'))
   AND ($10::text IS NULL OR c.flair ILIKE '%' || $10 || '%' ESCAPE '\\')
   AND ($11::boolean IS NULL
        OR ($11 = true AND c.url IS NULL)
        OR ($11 = false AND c.url IS NOT NULL))
   AND ($12::text IS NULL OR (c.url IS NOT NULL AND c.url ~* $12))
 ORDER BY c.dist ASC, c.doc_id DESC
 LIMIT $13::int;
`;

const SUGGEST_COMMUNITIES_SQL = `
SELECT c.name::text AS label, 'community' AS kind, c.member_count AS weight,
       similarity(c.name::text, $1) AS sim
  FROM community c
 WHERE c.visibility = 'public'
   AND (lower(c.name::text) LIKE lower($1) || '%' OR c.name::text % $1)
 ORDER BY (lower(c.name::text) LIKE lower($1) || '%') DESC, sim DESC, c.member_count DESC
 LIMIT $2::int;
`;

const SUGGEST_USERS_SQL = `
SELECT d.title AS label, 'user' AS kind, d.score AS weight,
       similarity(d.title, $1) AS sim
  FROM search_documents d
 WHERE d.doc_type = 'user'
   AND d.title IS NOT NULL
   AND (starts_with(lower(d.title), lower($1)) OR d.title % $1)
 ORDER BY starts_with(lower(d.title), lower($1)) DESC, sim DESC, d.score DESC
 LIMIT $2::int;
`;

const SUGGEST_TITLES_SQL = `
SELECT d.title AS label, 'post' AS kind, d.score AS weight,
       similarity(d.title, $1) AS sim
  FROM search_documents d
 WHERE d.doc_type = 'post'
   AND d.title IS NOT NULL
   AND (lower(d.title) LIKE lower($1) || '%' OR d.title % $1)
 ORDER BY (lower(d.title) LIKE lower($1) || '%') DESC, sim DESC, d.score DESC
 LIMIT $2::int;
`;

function mapRow(row) {
  const mapped = {
    id: row.doc_id,
    type: row.doc_type,
    title: row.title,
    snippet: formatSnippet(row.snippet),
    community: row.community_name
      ? { id: row.community_id === null ? null : Number(row.community_id), name: row.community_name }
      : null,
    author: row.author_name
      ? { id: row.author_id === null ? null : Number(row.author_id), username: row.author_name }
      : null,
    url: row.url,
    flair: row.flair,
    score: Number(row.score),
    comment_count: Number(row.comment_count),
    hot_score: Number(row.hot_score),
    created_at: row.created_at,
    rank: Number(row.sort_key),
    permalink: row.doc_type === "post" ? `/posts/${row.doc_id}`
      : row.doc_type === "community" ? `/r/${row.community_name}`
      : row.doc_type === "user" ? `/u/${row.author_name || row.title}`
      : row.post_id ? `/posts/${row.post_id}#comment-${row.doc_id}` : null,
  };
  if (row.matchType) mapped.matchType = row.matchType;
  return mapped;
}

function timeframeStart(timeframe) {
  const ms = TIMEFRAMES[timeframe];
  return ms ? new Date(Date.now() - ms) : null;
}

function buildFilterParams(parsed) {
  const filters = parsed.filters;
  return [
    CONTENT_TYPES[parsed.type],
    filters.community ?? null,
    filters.author ?? null,
    timeframeStart(parsed.timeframe),
    typeof filters.nsfw === "boolean" ? filters.nsfw : null,
    filters.title ? escapeLike(filters.title) : null,
    filters.body ? escapeLike(filters.body) : null,
    filters.url ? escapeLike(filters.url) : null,
    filters.flair ? escapeLike(filters.flair) : null,
    typeof filters.self === "boolean" ? filters.self : null,
    filters.site ? buildSiteRegex(filters.site) : null,
  ];
}

async function runSearch(parsed, { relaxed = false, cursor, ranker = rankerName(), limitOverride = null, fingerprint = null } = {}) {
  const hasText = parsed.text.length > 0;
  if (ranker === "bm25" && !hasText) ranker = "native";

  const fp = fingerprint || cursorFingerprint(parsed);
  const sql = buildSearchSql({ ranker, relaxed, hasText, sort: parsed.sort });
  const { sortKey, docId } = cursor ? decodeCursor(cursor, fp) : { sortKey: null, docId: null };
  const effectiveLimit = limitOverride ?? parsed.limit;

  const params = [
    parsed.text,
    ...buildFilterParams(parsed),
    sortKey,
    docId,
    effectiveLimit + 1,
  ];

  const started = process.hrtime.bigint();
  const { rows } = await pool.query(sql, params);
  const tookMs = Number(process.hrtime.bigint() - started) / 1e6;

  const page = rows.slice(0, effectiveLimit);
  const last = page[page.length - 1];
  const nextCursor = rows.length > effectiveLimit && last
    ? encodeCursor(Number(last.sort_key), last.doc_id, fp, relaxed)
    : null;

  return {
    rows: page,
    results: page.map(mapRow),
    next_cursor: nextCursor,
    took_ms: Number(tookMs.toFixed(1)),
    relaxed,
    ranker,
  };
}

async function runVectorSearch(parsed, queryVector) {
  const vecLiteral = toPgVector(queryVector);
  const params = [
    vecLiteral,
    ...buildFilterParams(parsed),
    VECTOR_CANDIDATE_CAP,
  ];
  const { rows } = await pool.query(VECTOR_SEARCH_SQL, params);
  return rows;
}

function paginateInMemory(rows, parsed, fp, cursor) {
  const { sortKey, docId } = cursor ? decodeCursor(cursor, fp) : { sortKey: null, docId: null };
  const filtered = sortKey === null
    ? rows
    : rows.filter((r) => {
        const rk = Number(r.sort_key);
        return rk < sortKey || (rk === sortKey && r.doc_id < docId);
      });
  const page = filtered.slice(0, parsed.limit);
  const last = page[page.length - 1];
  const hasMore = filtered.length > parsed.limit;
  const nextCursor = hasMore && last
    ? encodeCursor(Number(last.sort_key), last.doc_id, fp, false)
    : null;
  return { page, nextCursor, hasMore };
}

function fuseRrf(lexicalRows, vectorRows) {
  const byKey = new Map();

  lexicalRows.forEach((row, idx) => {
    const key = `${row.doc_type}:${row.doc_id}`;
    byKey.set(key, {
      row: { ...row },
      score: 1 / (RRF_K + idx + 1),
      inLexical: true,
      inVector: false,
    });
  });

  vectorRows.forEach((row, idx) => {
    const key = `${row.doc_type}:${row.doc_id}`;
    const existing = byKey.get(key);
    const add = 1 / (RRF_K + idx + 1);
    if (existing) {
      existing.score += add;
      existing.inVector = true;
    } else {
      byKey.set(key, {
        row: { ...row },
        score: add,
        inLexical: false,
        inVector: true,
      });
    }
  });

  return [...byKey.values()]
    .map((entry) => ({
      ...entry.row,
      sort_key: entry.score,
      matchType: entry.inLexical && entry.inVector
        ? "both"
        : entry.inLexical ? "lexical" : "semantic",
    }))
    .sort((a, b) => (b.sort_key - a.sort_key) || (a.doc_id < b.doc_id ? 1 : a.doc_id > b.doc_id ? -1 : 0));
}

function formatResponse(parsed, output, extra = {}) {
  const hasMore = Boolean(output.next_cursor);
  return {
    query: {
      raw: parsed.raw,
      text: parsed.text,
      filters: parsed.filters,
      type: parsed.type,
      sort: parsed.sort,
      timeframe: parsed.timeframe,
    },
    sort_served: parsed.sort,
    ranker: output.ranker || rankerName(),
    mode: extra.mode || "lexical",
    fallback: Boolean(extra.fallback),
    ...(extra.fallbackReason ? { fallbackReason: extra.fallbackReason } : {}),
    relaxed: Boolean(output.relaxed),
    took_ms: output.took_ms,
    items: output.results,
    results: output.results,
    nextCursor: output.next_cursor,
    next_cursor: output.next_cursor,
    hasMore,
    parsed: {
      text: parsed.text,
      filters: parsed.filters,
      type: parsed.type,
      sort: parsed.sort,
      timeframe: parsed.timeframe,
      mode: parsed.mode,
    },
  };
}

async function runLexicalSearch(parsed, input, fp) {
  const decoded = input.cursor ? decodeCursor(input.cursor, fp) : { relaxed: false };
  let output = await runSearch(parsed, {
    relaxed: decoded.relaxed,
    cursor: input.cursor,
    fingerprint: fp,
  });
  let relaxed = decoded.relaxed;

  // Recall fallback: if the strict AND query found nothing, retry with OR semantics
  // (the behaviour Reddit shipped in 2022). Only on the first page of a text query.
  if (output.results.length === 0 && parsed.text && !input.cursor) {
    const loose = await runSearch(parsed, { relaxed: true, fingerprint: fp });
    if (loose.results.length > 0) {
      output = loose;
      relaxed = true;
    }
  }

  output.relaxed = output.relaxed || relaxed;
  return output;
}

async function searchPosts(input) {
  const parsed = parseSearchQuery(input);
  const fp = cursorFingerprint(parsed);

  if (parsed.mode === "lexical") {
    const output = await runLexicalSearch(parsed, input, fp);
    return formatResponse(parsed, output, { mode: "lexical", fallback: false });
  }

  // Hybrid or semantic mode (users are always lexical + trigram only)
  if (parsed.type === "users") {
    const output = await runLexicalSearch(parsed, input, fp);
    return formatResponse(parsed, output, {
      mode: "lexical",
      fallback: true,
      fallbackReason: "users_lexical_only",
    });
  }

  if (!parsed.text) {
    const output = await runLexicalSearch(parsed, input, fp);
    return formatResponse(parsed, output, {
      mode: "lexical",
      fallback: true,
      fallbackReason: "empty_text",
    });
  }

  if (!isEmbeddingConfigured()) {
    const output = await runLexicalSearch(parsed, input, fp);
    return formatResponse(parsed, output, {
      mode: "lexical",
      fallback: true,
      fallbackReason: "embeddings_not_configured",
    });
  }

  // Validate cursor before calling the embedding provider
  if (input.cursor) {
    decodeCursor(input.cursor, fp);
  }

  const started = process.hrtime.bigint();
  let queryVector;
  try {
    queryVector = await embedQuery(parsed.text);
  } catch (err) {
    const output = await runLexicalSearch(parsed, input, fp);
    return formatResponse(parsed, output, {
      mode: "lexical",
      fallback: true,
      fallbackReason: err.message || "embedding_error",
    });
  }

  if (parsed.mode === "semantic") {
    const vectorRows = await runVectorSearch(parsed, queryVector);
    const { page, nextCursor } = paginateInMemory(vectorRows, parsed, fp, input.cursor);
    const tookMs = Number(process.hrtime.bigint() - started) / 1e6;
    const output = {
      results: page.map((r) => mapRow({ ...r, matchType: "semantic" })),
      next_cursor: nextCursor,
      took_ms: Number(tookMs.toFixed(1)),
      relaxed: false,
      ranker: "vector",
    };
    return formatResponse(parsed, output, { mode: "semantic", fallback: false });
  }

  // mode === "hybrid"
  const [lexicalRes, vectorRows] = await Promise.all([
    runSearch(parsed, { limitOverride: VECTOR_CANDIDATE_CAP, fingerprint: fp }),
    runVectorSearch(parsed, queryVector),
  ]);

  if (vectorRows.length === 0) {
    const output = await runLexicalSearch(parsed, input, fp);
    return formatResponse(parsed, output, {
      mode: "lexical",
      fallback: true,
      fallbackReason: "no_embeddings",
    });
  }

  const fused = fuseRrf(lexicalRes.rows, vectorRows);
  const { page, nextCursor } = paginateInMemory(fused, parsed, fp, input.cursor);
  const tookMs = Number(process.hrtime.bigint() - started) / 1e6;
  const output = {
    results: page.map(mapRow),
    next_cursor: nextCursor,
    took_ms: Number(tookMs.toFixed(1)),
    relaxed: false,
    ranker: `${lexicalRes.ranker}+rrf`,
  };
  return formatResponse(parsed, output, { mode: "hybrid", fallback: false });
}

const suggestCache = new Map();
const SUGGEST_TTL_MS = 30_000;

async function suggest(rawQuery, rawLimit) {
  const q = String(rawQuery ?? "").trim().slice(0, 64);
  if (!q) throw new SearchInputError("Query is required");

  const limit = rawLimit === undefined ? 6 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
    throw new SearchInputError("limit must be an integer between 1 and 10");
  }

  const key = `${q.toLowerCase()}:${limit}`;
  const cached = suggestCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;

  const [communities, users, titles] = await Promise.all([
    pool.query(SUGGEST_COMMUNITIES_SQL, [q, limit]),
    pool.query(SUGGEST_USERS_SQL, [q, limit]),
    pool.query(SUGGEST_TITLES_SQL, [q, limit]),
  ]);

  const seen = new Set();
  const value = [...communities.rows, ...users.rows, ...titles.rows]
    .sort((a, b) => (Number(b.sim) - Number(a.sim)) || (Number(b.weight) - Number(a.weight)))
    .filter((row) => {
      const dedupe = row.label.toLowerCase();
      if (seen.has(dedupe)) return false;
      seen.add(dedupe);
      return true;
    })
    .slice(0, limit)
    .map((row) => ({ label: row.label, kind: row.kind }));

  suggestCache.set(key, { value, expires: Date.now() + SUGGEST_TTL_MS });
  return value;
}

module.exports = {
  CANDIDATE_CAP,
  CONTENT_TYPES,
  SORTS,
  TIMEFRAMES,
  MODES,
  SearchInputError,
  buildSearchSql,
  parseSearchQuery,
  encodeCursor,
  decodeCursor,
  escapeLike,
  buildSiteRegex,
  normalizeHost,
  cursorFingerprint,
  formatSnippet,
  rankerName,
  searchPosts,
  suggest,
};
