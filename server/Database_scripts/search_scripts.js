// search_scripts.js
// Thin orchestration layer over `search_parser.js` and `search_sql.js`.
// Reuses origin/main's shared `pool.js` and lazy-loads `../AI/embed.js` for hybrid mode.

const pool = require("./pool");
const {
  CANDIDATE_CAP,
  VECTOR_CANDIDATE_CAP,
  buildFilterParams,
  buildSearchSql,
  VECTOR_SEARCH_SQL,
  SUGGEST_COMMUNITIES_SQL,
  SUGGEST_USERS_SQL,
  SUGGEST_TITLES_SQL,
} = require("./search_sql");
const {
  MODES,
  CONTENT_TYPES,
  SORTS,
  TIMEFRAMES,
  SearchInputError,
  escapeLike,
  normalizeHost,
  buildSiteRegex,
  parseSearchQuery,
  cursorFingerprint,
  encodeCursor,
  decodeCursor,
} = require("./search_parser");

const RRF_K = 60;
const SUGGEST_TTL_MS = 30_000;
const SUGGEST_MAX_ENTRIES = 200;
const EMBED_TTL_MS = 60_000;
const EMBED_MAX_ENTRIES = 200;
const EMBED_TIMEOUT_MS = 5000;

// Composite key matching search_documents' primary key (doc_type, doc_id) for safe tie-breaking.
const docCursorKey = (row) => `${row.doc_type}:${row.doc_id}`;

// Reads active lexical ranker from env (native ts_rank_cd by default, or optional bm25).
const rankerName = () =>
  String(process.env.SEARCH_RANKER || "native").toLowerCase() === "bm25" ? "bm25" : "native";

// Escape all HTML first; only restore <mark> highlights produced by ts_headline.
function formatSnippet(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/&lt;mark&gt;/g, "<mark>")
    .replace(/&lt;\/mark&gt;/g, "</mark>");
}

// Maps a DB row into the public API item shape with safe snippets and app-matching permalinks.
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
    score: Number(row.score),
    comment_count: Number(row.comment_count),
    hot_score: Number(row.hot_score),
    created_at: row.created_at,
    rank: Number(row.sort_key),
    permalink:
      row.doc_type === "post" ? `/posts/${row.doc_id}/comments`
      : row.doc_type === "community" ? `/r/${row.community_name}`
      : row.doc_type === "user" ? `/u/${row.author_name || row.title}`
      : row.post_id ? `/posts/${row.post_id}/comments#comment-${row.doc_id}` : null,
  };
  if (row.match_type) mapped.match_type = row.match_type;
  return mapped;
}

// Wraps results and query metadata into the canonical search API response envelope.
function formatResponse(parsed, output, { mode = "lexical", sortServed, fallback = false, fallbackReason } = {}) {
  return {
    query: {
      raw: parsed.raw,
      text: parsed.text,
      filters: parsed.filters,
      type: parsed.type,
      sort: parsed.sort,
      timeframe: parsed.timeframe,
      mode: parsed.mode,
    },
    sort_served: sortServed || parsed.sort,
    ranker: output.ranker || rankerName(),
    mode,
    fallback: Boolean(fallback),
    ...(fallbackReason ? { fallback_reason: fallbackReason } : {}),
    relaxed: Boolean(output.relaxed),
    took_ms: output.took_ms,
    results: output.results,
    next_cursor: output.next_cursor,
  };
}

// Merges lexical and vector rankings with Reciprocal Rank Fusion (1 / (60 + rank)).
function fuseRrf(lexicalRows, vectorRows) {
  const byKey = new Map();
  const add = (row, idx, side) => {
    const key = docCursorKey(row);
    const entry = byKey.get(key) || { row: { ...row }, score: 0, lexical: false, vector: false };
    entry.score += 1 / (RRF_K + idx + 1);
    entry[side] = true;
    byKey.set(key, entry);
  };

  lexicalRows.forEach((row, idx) => add(row, idx, "lexical"));
  vectorRows.forEach((row, idx) => add(row, idx, "vector"));

  return [...byKey.values()]
    .map((e) => ({
      ...e.row,
      sort_key: e.score,
      match_type: e.lexical && e.vector ? "both" : e.lexical ? "lexical" : "semantic",
    }))
    .sort((a, b) => {
      if (b.sort_key !== a.sort_key) return b.sort_key - a.sort_key;
      const ka = docCursorKey(a);
      const kb = docCursorKey(b);
      return ka < kb ? 1 : ka > kb ? -1 : 0;
    });
}

// Executes one keyset-paginated lexical search page and encodes the next cursor (+1 fetch).
async function runLexicalPage(parsed, { relaxed = false, cursor, limitOverride = null, fp } = {}) {
  const hasText = parsed.text.length > 0;
  let ranker = rankerName();
  if (ranker === "bm25" && !hasText) ranker = "native";

  const sql = buildSearchSql({ ranker, relaxed, hasText, sort: parsed.sort });
  const { sortKey, docId } = cursor ? decodeCursor(cursor, fp) : { sortKey: null, docId: null };
  const limit = limitOverride ?? parsed.limit;

  const started = process.hrtime.bigint();
  const { rows } = await pool.query(sql, [
    parsed.text,
    ...buildFilterParams(parsed),
    sortKey,
    docId,
    limit + 1,
  ]);
  const tookMs = Number(process.hrtime.bigint() - started) / 1e6;

  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor = rows.length > limit && last
    ? encodeCursor(Number(last.sort_key), docCursorKey(last), fp, relaxed)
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

// Runs strict AND search, falling back to OR matching on empty first-page text queries.
async function runLexicalWithFallback(parsed, cursor, fp) {
  const decoded = cursor ? decodeCursor(cursor, fp) : { relaxed: false };
  let output = await runLexicalPage(parsed, { relaxed: decoded.relaxed, cursor, fp });
  if (output.results.length === 0 && parsed.text && !cursor) {
    const loose = await runLexicalPage(parsed, { relaxed: true, fp });
    if (loose.results.length > 0) output = loose;
  }
  return output;
}

const embedCache = new Map();

// Embeds a query via shared AI/embed.js with 60 s caching and a 5 s timeout.
async function embedQuerySafe(text) {
  const key = String(text ?? "").trim().toLowerCase();
  const cached = embedCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;

  // Lazy-require origin/main's AI/embed.js so lexical mode never initializes GoogleGenAI.
  const { embded } = require("../AI/embed");
  let timer;
  try {
    const vec = await Promise.race([
      embded(text, "RETRIEVAL_QUERY"),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("embedding_timeout")), EMBED_TIMEOUT_MS);
      }),
    ]);
    if (!Array.isArray(vec) || vec.length !== 768) {
      throw new Error("invalid_embedding_dimension");
    }
    const literal = `[${vec.join(",")}]`;
    if (embedCache.size >= EMBED_MAX_ENTRIES) {
      embedCache.delete(embedCache.keys().next().value);
    }
    embedCache.set(key, { value: literal, expires: Date.now() + EMBED_TTL_MS });
    return literal;
  } finally {
    clearTimeout(timer);
  }
}

// Main entry point: runs lexical or hybrid (RRF) search with automatic lexical fallback.
async function searchPosts(input) {
  const parsed = parseSearchQuery(input);
  const fp = cursorFingerprint(parsed);

  if (parsed.mode === "lexical") {
    const output = await runLexicalWithFallback(parsed, input.cursor, fp);
    return formatResponse(parsed, output, { mode: "lexical" });
  }

  // Hybrid mode: only posts & communities have embeddings; users & comments stay lexical-only.
  if (parsed.type === "users" || parsed.type === "comments") {
    const output = await runLexicalWithFallback(parsed, input.cursor, fp);
    return formatResponse(parsed, output, {
      mode: "lexical",
      fallback: true,
      fallbackReason: `${parsed.type}_lexical_only`,
    });
  }
  if (!parsed.text) {
    const output = await runLexicalWithFallback(parsed, input.cursor, fp);
    return formatResponse(parsed, output, { mode: "lexical", fallback: true, fallbackReason: "empty_text" });
  }
  if (!process.env.GEMINI_API_KEY) {
    const output = await runLexicalWithFallback(parsed, input.cursor, fp);
    return formatResponse(parsed, output, { mode: "lexical", fallback: true, fallbackReason: "embeddings_not_configured" });
  }

  if (input.cursor) decodeCursor(input.cursor, fp);

  const started = process.hrtime.bigint();
  let vecLiteral;
  try {
    vecLiteral = await embedQuerySafe(parsed.text);
  } catch (err) {
    const output = await runLexicalWithFallback(parsed, input.cursor, fp);
    return formatResponse(parsed, output, {
      mode: "lexical",
      fallback: true,
      fallbackReason: err.message || "embedding_error",
    });
  }

  const [lexicalRes, vectorRes] = await Promise.all([
    runLexicalPage(parsed, { limitOverride: VECTOR_CANDIDATE_CAP, fp }),
    pool.query(VECTOR_SEARCH_SQL, [vecLiteral, ...buildFilterParams(parsed), VECTOR_CANDIDATE_CAP]),
  ]);

  if (vectorRes.rows.length === 0) {
    const output = await runLexicalWithFallback(parsed, input.cursor, fp);
    return formatResponse(parsed, output, { mode: "lexical", fallback: true, fallbackReason: "no_embeddings" });
  }

  const fused = fuseRrf(lexicalRes.rows, vectorRes.rows);
  const { sortKey, docId } = input.cursor ? decodeCursor(input.cursor, fp) : { sortKey: null, docId: null };
  const remaining = sortKey === null
    ? fused
    : fused.filter((r) => {
        const key = docCursorKey(r);
        return r.sort_key < sortKey || (r.sort_key === sortKey && key < docId);
      });

  const page = remaining.slice(0, parsed.limit);
  const last = page[page.length - 1];
  const nextCursor = remaining.length > parsed.limit && last
    ? encodeCursor(Number(last.sort_key), docCursorKey(last), fp, false)
    : null;
  const tookMs = Number(process.hrtime.bigint() - started) / 1e6;

  return formatResponse(
    parsed,
    {
      results: page.map(mapRow),
      next_cursor: nextCursor,
      took_ms: Number(tookMs.toFixed(1)),
      relaxed: false,
      ranker: `${lexicalRes.ranker}+rrf`,
    },
    { mode: "hybrid", sortServed: "relevance" }
  );
}

const suggestCache = new Map();

// Returns merged, deduped autocomplete suggestions with a bounded 30 s in-memory cache.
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
      const k = row.label.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit)
    .map((row) => ({ label: row.label, kind: row.kind }));

  if (suggestCache.size >= SUGGEST_MAX_ENTRIES) {
    suggestCache.delete(suggestCache.keys().next().value);
  }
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
