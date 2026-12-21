// search_sql.js
// Parameterized SQL builders for lexical FTS, shared 768-dim hybrid vector search,
// and autocomplete suggestions over `search_documents`.

const { CONTENT_TYPES, TIMEFRAMES, escapeLike, buildSiteRegex } = require("./search_parser");

const CANDIDATE_CAP = 1000;
const VECTOR_CANDIDATE_CAP = 200;

// Fixed LTR-lite weights summing to 1, applied to 0..1 percentile features.
const WEIGHTS = Object.freeze({
  relevance: 0.6,
  votes: 0.15,
  comments: 0.1,
  recency: 0.15,
});

// Converts a timeframe enum (hour/day/week/month/year/all) to a Date cutoff.
function timeframeStart(timeframe) {
  const ms = TIMEFRAMES[timeframe];
  return ms ? new Date(Date.now() - ms) : null;
}

// Builds the shared positional filter parameters ($2..$11) used by lexical and vector SQL.
function buildFilterParams(parsed) {
  const f = parsed.filters;
  return [
    CONTENT_TYPES[parsed.type],
    f.community ?? null,
    f.author ?? null,
    timeframeStart(parsed.timeframe),
    typeof f.nsfw === "boolean" ? f.nsfw : null,
    f.title ? escapeLike(f.title) : null,
    f.body ? escapeLike(f.body) : null,
    f.url ? escapeLike(f.url) : null,
    typeof f.self === "boolean" ? f.self : null,
    f.site ? buildSiteRegex(f.site) : null,
  ];
}

// Builds the parameterized lexical CTE query (FTS/BM25 + trigram + percentile blend + keyset).
function buildSearchSql({ ranker, relaxed, hasText, sort }) {
  const tsqueryExpr = relaxed
    ? "replace(plainto_tsquery('english', $1)::text, ' & ', ' | ')::tsquery"
    : "websearch_to_tsquery('english', $1)";

  const baseRankExpr =
    ranker === "bm25"
      ? "-(d.tsv <@> to_bm25query(to_tsvector('english', $1), 'search_documents_bm25'))"
      : "ts_rank_cd('{0.1,0.2,0.4,1.0}'::float4[], d.tsv, q.tsq, 32)";

  // Communities and users also match & rank on prefix/trigram similarity (typos + partial names).
  const rankExpr = hasText
    ? `GREATEST(${baseRankExpr}, CASE WHEN d.doc_type IN ('user', 'community') AND d.title IS NOT NULL THEN similarity(d.title, $1)::double precision ELSE 0::double precision END)`
    : baseRankExpr;

  const matchExpr = hasText
    ? `(d.tsv @@ q.tsq OR (d.doc_type IN ('user', 'community') AND (d.tsv @@ websearch_to_tsquery('simple', $1) OR (d.title IS NOT NULL AND (starts_with(lower(d.title), lower($1)) OR d.title % $1)))))`
    : "TRUE";

  const retrievalOrder =
    sort === "hot" ? "d.hot_score DESC, d.doc_type DESC, d.doc_id DESC"
    : sort === "top" ? "d.score DESC, d.doc_type DESC, d.doc_id DESC"
    : sort === "new" ? "d.created_at DESC, d.doc_type DESC, d.doc_id DESC"
    : sort === "comments" ? "d.comment_count DESC, d.doc_type DESC, d.doc_id DESC"
    : hasText ? "text_rank DESC, d.doc_type DESC, d.doc_id DESC"
    : "d.hot_score DESC, d.doc_type DESC, d.doc_id DESC";

  const sortKeyExpr =
    sort === "hot" ? "f.hot_score"
    : sort === "top" ? "f.score::double precision"
    : sort === "new" ? "extract(epoch FROM f.created_at)"
    : sort === "comments" ? "f.comment_count::double precision"
    : hasText
      ? `${WEIGHTS.relevance} * f.rel_norm + ${WEIGHTS.votes} * f.votes_pct + ${WEIGHTS.comments} * f.comments_pct + ${WEIGHTS.recency} * f.recency_pct`
      : `${WEIGHTS.votes} * f.votes_pct + ${WEIGHTS.comments} * f.comments_pct + ${WEIGHTS.recency} * f.recency_pct`;

  return `
WITH q AS (SELECT ${tsqueryExpr} AS tsq),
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
       AND ($10::boolean IS NULL
            OR ($10 = true AND d.url IS NULL)
            OR ($10 = false AND d.url IS NOT NULL))
       AND ($11::text IS NULL OR (d.url IS NOT NULL AND d.url ~* $11))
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
scored AS (SELECT f.*, ${sortKeyExpr} AS sort_key FROM featured f)
SELECT s.doc_type, s.doc_id, s.post_id, s.community_id, s.community_name,
       s.author_id, s.author_name, s.title, s.body, s.url,
       s.score, s.comment_count, s.hot_score, s.created_at, s.is_nsfw, s.sort_key,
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
 WHERE ($12::double precision IS NULL
        OR (s.sort_key, s.doc_type || ':' || s.doc_id) < ($12::double precision, $13::text))
 ORDER BY s.sort_key DESC, (s.doc_type || ':' || s.doc_id) DESC
 LIMIT $14::int;
`;
}

// Unified 768-dim vector search over shared `post_embeddings` + `community_embeddings`.
// Joins `search_documents` so private/restricted communities never leak. Users excluded.
const VECTOR_SEARCH_SQL = `
WITH candidates AS (
    SELECT d.doc_type, d.doc_id, d.post_id, d.community_id, d.community_name,
           d.author_id, d.author_name, d.title, d.body, d.url,
           d.score, d.comment_count, d.hot_score, d.created_at, d.is_nsfw,
           (pe.embedding <=> $1::vector)::double precision AS dist
      FROM post_embeddings pe
      JOIN search_documents d
        ON d.doc_type = 'post' AND d.doc_id = pe.post_id::text
     WHERE d.doc_type = ANY($2::text[])
    UNION ALL
    SELECT d.doc_type, d.doc_id, d.post_id, d.community_id, d.community_name,
           d.author_id, d.author_name, d.title, d.body, d.url,
           d.score, d.comment_count, d.hot_score, d.created_at, d.is_nsfw,
           (ce.embedding <=> $1::vector)::double precision AS dist
      FROM community_embeddings ce
      JOIN search_documents d
        ON d.doc_type = 'community' AND d.doc_id = ce.community_id::text
     WHERE d.doc_type = ANY($2::text[])
)
SELECT c.doc_type, c.doc_id, c.post_id, c.community_id, c.community_name,
       c.author_id, c.author_name, c.title, c.body, c.url,
       c.score, c.comment_count, c.hot_score, c.created_at, c.is_nsfw,
       (1.0 - c.dist)::double precision AS sort_key,
       CASE WHEN c.doc_type = 'community' THEN coalesce(c.body, c.title, '')
            WHEN c.doc_type = 'post' THEN coalesce(nullif(c.body, ''), c.title, '')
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
   AND ($10::boolean IS NULL
        OR ($10 = true AND c.url IS NULL)
        OR ($10 = false AND c.url IS NOT NULL))
   AND ($11::text IS NULL OR (c.url IS NOT NULL AND c.url ~* $11))
 ORDER BY c.dist ASC, (c.doc_type || ':' || c.doc_id) DESC
 LIMIT $12::int;
`;

// Prefix + trigram autocomplete for public communities (uses idx_search_documents_title_trgm).
const SUGGEST_COMMUNITIES_SQL = `
SELECT d.title AS label, 'community' AS kind, d.score AS weight,
       similarity(d.title, $1) AS sim
  FROM search_documents d
 WHERE d.doc_type = 'community'
   AND d.title IS NOT NULL
   AND (starts_with(lower(d.title), lower($1)) OR d.title % $1)
 ORDER BY starts_with(lower(d.title), lower($1)) DESC, sim DESC, d.score DESC
 LIMIT $2::int;
`;

// Prefix + trigram autocomplete for public usernames (lexical only, no emails).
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

// Prefix + trigram autocomplete for public post titles, ordered by match then score.
const SUGGEST_TITLES_SQL = `
SELECT d.title AS label, 'post' AS kind, d.score AS weight,
       similarity(d.title, $1) AS sim
  FROM search_documents d
 WHERE d.doc_type = 'post'
   AND d.title IS NOT NULL
   AND (starts_with(lower(d.title), lower($1)) OR d.title % $1)
 ORDER BY starts_with(lower(d.title), lower($1)) DESC, sim DESC, d.score DESC
 LIMIT $2::int;
`;

module.exports = {
  CANDIDATE_CAP,
  VECTOR_CANDIDATE_CAP,
  buildFilterParams,
  buildSearchSql,
  VECTOR_SEARCH_SQL,
  SUGGEST_COMMUNITIES_SQL,
  SUGGEST_USERS_SQL,
  SUGGEST_TITLES_SQL,
};
