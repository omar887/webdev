-- 0003_search_bm25.optional.sql
-- OPTIONAL. Apply only when the Neon project exposes the lakebase_text extension
-- (Lakebase Search). Neon retired ParadeDB's pg_search on 2026-09-21; lakebase_text is
-- its BM25 replacement and indexes the standard tsvector column.
--
-- Then run the API with SEARCH_RANKER=bm25. Without this file the API stays on ts_rank_cd
-- and returns the same response shape.
--
--   psql "$DATABASE_URL_UNPOOLED" -f 0003_search_bm25.optional.sql

CREATE EXTENSION IF NOT EXISTS lakebase_text;

-- Corpus statistics are computed at build time and refreshed by VACUUM; build after the
-- initial data load (npm run db:reindex && VACUUM ANALYZE search_documents).
-- default_limit must be >= the API's candidate cap so re-ranking still sees every candidate.
CREATE INDEX IF NOT EXISTS search_documents_bm25
    ON search_documents USING lakebase_bm25 (tsv)
    WITH (default_limit = 1000);

-- For a table used almost entirely for search, keep insert statistics fresh.
ALTER TABLE search_documents SET (autovacuum_vacuum_insert_scale_factor = 0);
