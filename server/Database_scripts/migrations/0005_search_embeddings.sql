-- 0005_search_embeddings.sql
-- Additive 768-dim pgvector storage for communities (aligned with gemini-embedding-001).
--   • Posts read from the existing `post_embeddings` table owned by origin/rabbitmq (not modified here).
--   • Communities get a small dedicated `community_embeddings` table (vector(768)).
--   • Users intentionally stay lexical + trigram only (no embeddings).
-- Safe to re-run.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS community_embeddings (
    community_id BIGINT PRIMARY KEY REFERENCES community(id) ON DELETE CASCADE,
    model        TEXT NOT NULL DEFAULT 'gemini-embedding-001',
    content_hash TEXT,
    embedding    vector(768) NOT NULL,
    embedded_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_community_embeddings_hnsw
    ON community_embeddings USING hnsw (embedding vector_cosine_ops);
