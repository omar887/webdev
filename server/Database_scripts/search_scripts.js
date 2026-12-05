// search_scripts.js
// All SQL for search lives here (repository convention: Database_scripts/*_scripts.js).
// The derived index is `search_documents` (see migrations/0002_search.sql).

const { pool } = require("../db");

const CANDIDATE_CAP = 1000;

const CONTENT_TYPES = Object.freeze({
  posts: ["post"],
  comments: ["comment"],
  communities: ["community"],
  all: ["post", "comment", "community"],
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
  constructor(message) {
    super(message);
    this.name = "SearchInputError";
    this.status = 400;
  }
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
          filters.site = value;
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
    // Reddit's boolean operators are upper-case; Postgres wants OR / -term.
    .replace(/\bNOT\b/g, "-")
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

  const limit = raw.limit === undefined ? 25 : Number(raw.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new SearchInputError("limit must be an integer between 1 and 50");
  }

  if (!text && Object.keys(filters).length === 0) {
    throw new SearchInputError("Query is required");
  }

  return { raw: source, text, filters, type, sort, timeframe, limit };
}

function encodeCursor(sortKey, docId) {
  return Buffer.from(JSON.stringify({ k: sortKey, i: docId }), "utf8").toString("base64url");
}

function decodeCursor(cursor) {
  if (!cursor) return { sortKey: null, docId: null };
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(String(cursor), "base64url").toString("utf8"));
  } catch {
    throw new SearchInputError("Invalid cursor");
  }
  const sortKey = Number(parsed.k);
  if (!Number.isFinite(sortKey) || typeof parsed.i !== "string") {
    throw new SearchInputError("Invalid cursor");
  }
  return { sortKey, docId: parsed.i };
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
  const rankExpr =
    ranker === "bm25"
      ? "-(d.tsv <@> to_bm25query(to_tsvector('english', $1), 'search_documents_bm25'))"
      : "ts_rank_cd('{0.1,0.2,0.4,1.0}'::float4[], d.tsv, q.tsq, 32)";

  const matchExpr = hasText ? "d.tsv @@ q.tsq" : "TRUE";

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
       AND ($7::text IS NULL OR d.title ILIKE '%' || $7 || '%')
       AND ($8::text IS NULL OR d.body ILIKE '%' || $8 || '%')
       AND ($9::text IS NULL OR d.url ILIKE '%' || $9 || '%')
       AND ($10::text IS NULL OR d.flair ILIKE '%' || $10 || '%')
       AND ($11::boolean IS NULL
            OR ($11 = true AND d.url IS NULL)
            OR ($11 = false AND d.url IS NOT NULL))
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
            WHEN s.doc_type = 'post'
            THEN ts_headline('english', coalesce(nullif(s.body, ''), s.title, ''), (SELECT tsq FROM q),
                             'StartSel=<mark>,StopSel=</mark>,MaxWords=35,MinWords=10,ShortWord=3')
            ELSE ts_headline('english', coalesce(s.body, ''), (SELECT tsq FROM q),
                             'StartSel=<mark>,StopSel=</mark>,MaxWords=35,MinWords=10,ShortWord=3')
       END AS snippet
  FROM scored s
 WHERE ($12::double precision IS NULL
        OR (s.sort_key, s.doc_id) < ($12::double precision, $13::text))
 ORDER BY s.sort_key DESC, s.doc_id DESC
 LIMIT $14::int;
`;
}

const SUGGEST_COMMUNITIES_SQL = `
SELECT c.name::text AS label, 'community' AS kind, c.member_count AS weight,
       similarity(c.name::text, $1) AS sim
  FROM community c
 WHERE c.visibility = 'public'
   AND (lower(c.name::text) LIKE lower($1) || '%' OR c.name::text % $1)
 ORDER BY (lower(c.name::text) LIKE lower($1) || '%') DESC, sim DESC, c.member_count DESC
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
  return {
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
      : row.post_id ? `/posts/${row.post_id}#comment-${row.doc_id}` : null,
  };
}

function timeframeStart(timeframe) {
  const ms = TIMEFRAMES[timeframe];
  return ms ? new Date(Date.now() - ms) : null;
}

async function runSearch(parsed, { relaxed = false, cursor, ranker = rankerName() } = {}) {
  const hasText = parsed.text.length > 0;
  if (ranker === "bm25" && !hasText) ranker = "native";

  const sql = buildSearchSql({ ranker, relaxed, hasText, sort: parsed.sort });
  const { sortKey, docId } = decodeCursor(cursor);
  const filters = parsed.filters;

  const params = [
    parsed.text,
    CONTENT_TYPES[parsed.type],
    filters.community ?? null,
    filters.author ?? null,
    timeframeStart(parsed.timeframe),
    typeof filters.nsfw === "boolean" ? filters.nsfw : null,
    filters.title ?? null,
    filters.body ?? null,
    filters.site ?? null,
    filters.flair ?? null,
    typeof filters.self === "boolean" ? filters.self : null,
    sortKey,
    docId,
    parsed.limit + 1,
  ];

  const started = process.hrtime.bigint();
  const { rows } = await pool.query(sql, params);
  const tookMs = Number(process.hrtime.bigint() - started) / 1e6;

  const page = rows.slice(0, parsed.limit);
  const last = page[page.length - 1];
  const nextCursor = rows.length > parsed.limit && last
    ? encodeCursor(Number(last.sort_key), last.doc_id)
    : null;

  return {
    results: page.map(mapRow),
    next_cursor: nextCursor,
    took_ms: Number(tookMs.toFixed(1)),
    relaxed,
    ranker,
  };
}

async function searchPosts(input) {
  const parsed = parseSearchQuery(input);
  let output = await runSearch(parsed, { cursor: input.cursor });
  let relaxed = false;

  // Recall fallback: if the strict AND query found nothing, retry with OR semantics
  // (the behaviour Reddit shipped in 2022). Only on the first page of a text query.
  if (output.results.length === 0 && parsed.text && !input.cursor) {
    const loose = await runSearch(parsed, { relaxed: true });
    if (loose.results.length > 0) {
      output = loose;
      relaxed = true;
    }
  }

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
    ranker: output.ranker,
    relaxed: output.relaxed || relaxed,
    took_ms: output.took_ms,
    results: output.results,
    next_cursor: output.next_cursor,
  };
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

  const [communities, titles] = await Promise.all([
    pool.query(SUGGEST_COMMUNITIES_SQL, [q, limit]),
    pool.query(SUGGEST_TITLES_SQL, [q, limit]),
  ]);

  const seen = new Set();
  const value = [...communities.rows, ...titles.rows]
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
  SearchInputError,
  buildSearchSql,
  parseSearchQuery,
  encodeCursor,
  decodeCursor,
  formatSnippet,
  rankerName,
  searchPosts,
  suggest,
};
