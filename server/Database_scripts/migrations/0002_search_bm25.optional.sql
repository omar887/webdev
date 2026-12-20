-- 0002_search_bm25.optional.sql
-- Optional BM25 upgrade via Neon's `lakebase_text` extension.
-- Apply with: npm run db:migrate -- --optional (then set SEARCH_RANKER=bm25).

CREATE EXTENSION IF NOT EXISTS lakebase_text;

CREATE INDEX IF NOT EXISTS search_documents_bm25
    ON search_documents USING lakebase_bm25 (tsv)
    WITH (default_limit = 1000);
