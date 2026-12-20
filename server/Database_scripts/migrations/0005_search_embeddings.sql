-- 0005_search_embeddings.sql
-- Shared 768-dim pgvector storage aligned with gemini-embedding-001 (origin/rabbitmq).
--   • Posts reuse the existing `post_embeddings` table (post_id UUID, vector(768)).
--   • Communities get a small dedicated `community_embeddings` table (vector(768)).
--   • Users intentionally stay lexical + trigram only (no embeddings).
-- Safe to re-run.

CREATE EXTENSION IF NOT EXISTS vector;

-- Keep post_embeddings owned by the posts/RabbitMQ pipeline; just ensure it exists
-- on fresh databases and has an HNSW cosine index for fast hybrid search.
CREATE TABLE IF NOT EXISTS post_embeddings (
    post_id   UUID PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
    embedding vector(768) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_post_embeddings_hnsw
    ON post_embeddings USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS community_embeddings (
    community_id BIGINT PRIMARY KEY REFERENCES community(id) ON DELETE CASCADE,
    model        TEXT NOT NULL DEFAULT 'gemini-embedding-001',
    content_hash TEXT,
    embedding    vector(768) NOT NULL,
    embedded_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_community_embeddings_hnsw
    ON community_embeddings USING hnsw (embedding vector_cosine_ops);
