-- 0005_search_embeddings.sql
-- Additive vector storage for hybrid semantic + lexical search over search_documents.
-- Uses pgvector with HNSW cosine distance index. Safe to re-run.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS search_embeddings (
    doc_type     TEXT NOT NULL CHECK (doc_type IN ('post', 'comment', 'community')),
    doc_id       TEXT NOT NULL,
    model        TEXT NOT NULL,
    dimensions   INTEGER NOT NULL DEFAULT 384,
    content_hash TEXT NOT NULL,
    embedding    vector(384) NOT NULL,
    embedded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (doc_type, doc_id),
    FOREIGN KEY (doc_type, doc_id) REFERENCES search_documents(doc_type, doc_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_search_embeddings_hnsw
    ON search_embeddings USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_search_embeddings_model
    ON search_embeddings (model);
