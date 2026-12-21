-- 0001_search.sql
-- Single, clean, idempotent search migration aligned with the live Neon Postgres 18 schema.
-- Never modifies existing app tables (users, community, posts, comments) or post_embeddings.
--
--   • Posts, comments, communities, and public users sync synchronously into `search_documents`.
--   • Private/restricted communities are excluded at write time (no leakage).
--   • User email and password_hash are never indexed.
--   • Communities get a dedicated 768-dim `community_embeddings` table (same model as post_embeddings).
--   • Users intentionally stay lexical + trigram only (no embeddings).

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;

-- Builds a weighted tsvector: A title (1.0), B community name (0.4), C body/url (0.2).
CREATE OR REPLACE FUNCTION search_tsv(p_title TEXT, p_community TEXT, p_body TEXT)
RETURNS TSVECTOR LANGUAGE sql IMMUTABLE AS $$
    SELECT setweight(to_tsvector('english', coalesce(p_title, '')),     'A')
        || setweight(to_tsvector('english', coalesce(p_community, '')), 'B')
        || setweight(to_tsvector('english', coalesce(p_body, '')),      'C');
$$;

-- Local copy of Reddit hot ranking so search never depends on an external function signature.
CREATE OR REPLACE FUNCTION search_reddit_hot(score INT, created_at TIMESTAMPTZ)
RETURNS DOUBLE PRECISION LANGUAGE sql IMMUTABLE AS $$
    SELECT round(
        (sign(score) * log(10, greatest(abs(score), 1))
         + (extract(epoch FROM created_at) - 1134028003) / 45000.0)::numeric,
        7
    )::double precision;
$$;

CREATE TABLE IF NOT EXISTS search_documents (
    doc_type       TEXT NOT NULL CHECK (doc_type IN ('post', 'comment', 'community', 'user')),
    doc_id         TEXT NOT NULL,
    post_id        TEXT,
    community_id   BIGINT,
    community_name TEXT,
    author_id      BIGINT,
    author_name    TEXT,
    title          TEXT,
    body           TEXT,
    url            TEXT,
    tsv            TSVECTOR NOT NULL,
    score          INTEGER NOT NULL DEFAULT 0,
    comment_count  INTEGER NOT NULL DEFAULT 0,
    hot_score      DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at     TIMESTAMPTZ NOT NULL,
    is_nsfw        BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (doc_type, doc_id)
);

CREATE INDEX IF NOT EXISTS idx_search_documents_tsv
    ON search_documents USING GIN (tsv);
CREATE INDEX IF NOT EXISTS idx_search_documents_title_trgm
    ON search_documents USING GIN (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_search_documents_community_new
    ON search_documents (doc_type, community_name, created_at DESC, doc_id);
CREATE INDEX IF NOT EXISTS idx_search_documents_top
    ON search_documents (doc_type, score DESC, doc_id);
CREATE INDEX IF NOT EXISTS idx_search_documents_hot
    ON search_documents (doc_type, hot_score DESC, doc_id);
CREATE INDEX IF NOT EXISTS idx_search_documents_comments
    ON search_documents (doc_type, comment_count DESC, doc_id);
CREATE INDEX IF NOT EXISTS idx_search_documents_author
    ON search_documents (doc_type, author_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_search_documents_post
    ON search_documents (post_id) WHERE doc_type = 'comment';

-- Dedicated 768-dim vectors for public communities (gemini-embedding-001).
-- Posts reuse the existing `post_embeddings` table owned by the RabbitMQ pipeline.
CREATE TABLE IF NOT EXISTS community_embeddings (
    community_id BIGINT PRIMARY KEY REFERENCES community(id) ON DELETE CASCADE,
    model        TEXT NOT NULL DEFAULT 'gemini-embedding-001',
    content_hash TEXT,
    embedding    vector(768) NOT NULL,
    embedded_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_community_embeddings_hnsw
    ON community_embeddings USING hnsw (embedding vector_cosine_ops);

------------------------------------------------------------------ posts → search_documents

-- Syncs post writes into search_documents; fast-paths vote/score updates without rebuilding tsv.
CREATE OR REPLACE FUNCTION search_sync_post()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_community_name TEXT;
    v_author_name    TEXT;
    v_is_nsfw        BOOLEAN;
    v_visibility     TEXT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM search_documents WHERE doc_type = 'post' AND doc_id = OLD.id::text;
        DELETE FROM search_documents WHERE doc_type = 'comment' AND post_id = OLD.id::text;
        RETURN NULL;
    END IF;

    -- Fast path for score/vote/comment_count updates: skip recomputing tsv.
    IF TG_OP = 'UPDATE'
       AND OLD.title IS NOT DISTINCT FROM NEW.title
       AND OLD.body IS NOT DISTINCT FROM NEW.body
       AND OLD.url IS NOT DISTINCT FROM NEW.url
       AND OLD.community_id IS NOT DISTINCT FROM NEW.community_id
       AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id THEN
        UPDATE search_documents
           SET score         = NEW.score,
               comment_count = NEW.comment_count,
               hot_score     = coalesce(NEW.hot_score, search_reddit_hot(NEW.score, NEW.created_at))
         WHERE doc_type = 'post' AND doc_id = NEW.id::text;
        IF FOUND THEN
            RETURN NULL;
        END IF;
    END IF;

    SELECT c.name::text, c.is_nsfw, c.visibility, coalesce(u.username::text, '[deleted]')
      INTO v_community_name, v_is_nsfw, v_visibility, v_author_name
      FROM community c
      LEFT JOIN users u ON u.id = NEW.user_id
     WHERE c.id = NEW.community_id;

    IF NOT FOUND OR v_visibility <> 'public' THEN
        DELETE FROM search_documents WHERE doc_type = 'post' AND doc_id = NEW.id::text;
        DELETE FROM search_documents WHERE doc_type = 'comment' AND post_id = NEW.id::text;
        RETURN NULL;
    END IF;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
    ) VALUES (
        'post', NEW.id::text, NULL, NEW.community_id, v_community_name, NEW.user_id, v_author_name,
        NEW.title, NEW.body, NEW.url,
        search_tsv(NEW.title, v_community_name, coalesce(NEW.body, '') || ' ' || coalesce(NEW.url, '')),
        NEW.score, NEW.comment_count,
        coalesce(NEW.hot_score, search_reddit_hot(NEW.score, NEW.created_at)),
        NEW.created_at, coalesce(v_is_nsfw, false)
    )
    ON CONFLICT (doc_type, doc_id) DO UPDATE SET
        community_id   = EXCLUDED.community_id,
        community_name = EXCLUDED.community_name,
        author_id      = EXCLUDED.author_id,
        author_name    = EXCLUDED.author_name,
        title          = EXCLUDED.title,
        body           = EXCLUDED.body,
        url            = EXCLUDED.url,
        tsv            = EXCLUDED.tsv,
        score          = EXCLUDED.score,
        comment_count  = EXCLUDED.comment_count,
        hot_score      = EXCLUDED.hot_score,
        created_at     = EXCLUDED.created_at,
        is_nsfw        = EXCLUDED.is_nsfw;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS posts_search_sync ON posts;
CREATE TRIGGER posts_search_sync
AFTER INSERT OR UPDATE OR DELETE ON posts
FOR EACH ROW EXECUTE FUNCTION search_sync_post();

---------------------------------------------------------------- comments → search_documents

-- Syncs comment writes into search_documents; removes deleted/non-public comments and fast-paths score updates.
CREATE OR REPLACE FUNCTION search_sync_comment()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_community_id   BIGINT;
    v_community_name TEXT;
    v_author_name    TEXT;
    v_is_nsfw        BOOLEAN;
    v_visibility     TEXT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM search_documents WHERE doc_type = 'comment' AND doc_id = OLD.id::text;
        RETURN NULL;
    END IF;

    IF NEW.deleted_at IS NOT NULL THEN
        DELETE FROM search_documents WHERE doc_type = 'comment' AND doc_id = NEW.id::text;
        RETURN NULL;
    END IF;

    -- Fast path for comment score updates: skip recomputing tsv.
    IF TG_OP = 'UPDATE'
       AND OLD.deleted_at IS NULL
       AND OLD.body IS NOT DISTINCT FROM NEW.body
       AND OLD.post_id IS NOT DISTINCT FROM NEW.post_id
       AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id THEN
        UPDATE search_documents
           SET score     = NEW.score,
               hot_score = search_reddit_hot(NEW.score, NEW.created_at)
         WHERE doc_type = 'comment' AND doc_id = NEW.id::text;
        IF FOUND THEN
            RETURN NULL;
        END IF;
    END IF;

    SELECT p.community_id, c.name::text, c.is_nsfw, c.visibility, coalesce(u.username::text, '[deleted]')
      INTO v_community_id, v_community_name, v_is_nsfw, v_visibility, v_author_name
      FROM posts p
      JOIN community c ON c.id = p.community_id
      LEFT JOIN users u ON u.id = NEW.user_id
     WHERE p.id = NEW.post_id;

    IF NOT FOUND OR v_visibility <> 'public' THEN
        DELETE FROM search_documents WHERE doc_type = 'comment' AND doc_id = NEW.id::text;
        RETURN NULL;
    END IF;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
    ) VALUES (
        'comment', NEW.id::text, NEW.post_id::text, v_community_id, v_community_name,
        NEW.user_id, v_author_name, NULL, NEW.body, NULL,
        search_tsv('', v_community_name, NEW.body),
        NEW.score, 0, search_reddit_hot(NEW.score, NEW.created_at), NEW.created_at,
        coalesce(v_is_nsfw, false)
    )
    ON CONFLICT (doc_type, doc_id) DO UPDATE SET
        post_id        = EXCLUDED.post_id,
        community_id   = EXCLUDED.community_id,
        community_name = EXCLUDED.community_name,
        author_id      = EXCLUDED.author_id,
        author_name    = EXCLUDED.author_name,
        body           = EXCLUDED.body,
        tsv            = EXCLUDED.tsv,
        score          = EXCLUDED.score,
        hot_score      = EXCLUDED.hot_score,
        created_at     = EXCLUDED.created_at,
        is_nsfw        = EXCLUDED.is_nsfw;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS comments_search_sync ON comments;
CREATE TRIGGER comments_search_sync
AFTER INSERT OR UPDATE OR DELETE ON comments
FOR EACH ROW EXECUTE FUNCTION search_sync_comment();

--------------------------------------------------------------- community → search_documents

-- Syncs public communities; purges non-public trees, backfills on public transition, propagates renames/NSFW.
CREATE OR REPLACE FUNCTION search_sync_community()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' OR NEW.visibility <> 'public' THEN
        DELETE FROM search_documents
         WHERE community_id = CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
        RETURN NULL;
    END IF;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
    ) VALUES (
        'community', NEW.id::text, NULL, NEW.id, NEW.name::text, NEW.creator, NULL,
        NEW.name::text, NEW.title || ' ' || coalesce(NEW.description, ''), NULL,
        setweight(to_tsvector('simple', coalesce(NEW.name::text, '')), 'A')
            || setweight(to_tsvector('english', coalesce(NEW.title, '')), 'A')
            || setweight(to_tsvector('english', coalesce(NEW.description, '')), 'C'),
        NEW.member_count, 0, 0, NEW.created_at, coalesce(NEW.is_nsfw, false)
    )
    ON CONFLICT (doc_type, doc_id) DO UPDATE SET
        community_name = EXCLUDED.community_name,
        title          = EXCLUDED.title,
        body           = EXCLUDED.body,
        tsv            = EXCLUDED.tsv,
        score          = EXCLUDED.score,
        created_at     = EXCLUDED.created_at,
        is_nsfw        = EXCLUDED.is_nsfw;

    -- Backfill posts and comments when a community transitions from non-public to public.
    IF TG_OP = 'UPDATE' AND OLD.visibility <> 'public' AND NEW.visibility = 'public' THEN
        INSERT INTO search_documents (
            doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
            title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
        )
        SELECT 'post', p.id::text, NULL, p.community_id, NEW.name::text, p.user_id, coalesce(u.username::text, '[deleted]'),
               p.title, p.body, p.url,
               search_tsv(p.title, NEW.name::text, coalesce(p.body, '') || ' ' || coalesce(p.url, '')),
               p.score, p.comment_count,
               coalesce(p.hot_score, search_reddit_hot(p.score, p.created_at)),
               p.created_at, coalesce(NEW.is_nsfw, false)
          FROM posts p
          LEFT JOIN users u ON u.id = p.user_id
         WHERE p.community_id = NEW.id
        ON CONFLICT (doc_type, doc_id) DO UPDATE SET
            community_name = EXCLUDED.community_name,
            author_name    = EXCLUDED.author_name,
            title          = EXCLUDED.title,
            body           = EXCLUDED.body,
            url            = EXCLUDED.url,
            tsv            = EXCLUDED.tsv,
            score          = EXCLUDED.score,
            comment_count  = EXCLUDED.comment_count,
            hot_score      = EXCLUDED.hot_score,
            created_at     = EXCLUDED.created_at,
            is_nsfw        = EXCLUDED.is_nsfw;

        INSERT INTO search_documents (
            doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
            title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
        )
        SELECT 'comment', cm.id::text, cm.post_id::text, p.community_id, NEW.name::text, cm.user_id,
               coalesce(u.username::text, '[deleted]'), NULL, cm.body, NULL,
               search_tsv('', NEW.name::text, cm.body),
               cm.score, 0, search_reddit_hot(cm.score, cm.created_at), cm.created_at,
               coalesce(NEW.is_nsfw, false)
          FROM comments cm
          JOIN posts p ON p.id = cm.post_id
          LEFT JOIN users u ON u.id = cm.user_id
         WHERE p.community_id = NEW.id
           AND cm.deleted_at IS NULL
        ON CONFLICT (doc_type, doc_id) DO UPDATE SET
            community_name = EXCLUDED.community_name,
            author_name    = EXCLUDED.author_name,
            body           = EXCLUDED.body,
            tsv            = EXCLUDED.tsv,
            score          = EXCLUDED.score,
            hot_score      = EXCLUDED.hot_score,
            created_at     = EXCLUDED.created_at,
            is_nsfw        = EXCLUDED.is_nsfw;
    END IF;

    -- Propagate community rename or NSFW flag changes to its posts and comments.
    IF TG_OP = 'UPDATE' AND (NEW.name IS DISTINCT FROM OLD.name OR NEW.is_nsfw IS DISTINCT FROM OLD.is_nsfw) THEN
        UPDATE search_documents d
           SET community_name = NEW.name::text,
               is_nsfw        = coalesce(NEW.is_nsfw, false),
               tsv            = search_tsv(d.title, NEW.name::text, coalesce(d.body, '') || ' ' || coalesce(d.url, ''))
         WHERE d.community_id = NEW.id
           AND d.doc_type <> 'community';
    END IF;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS community_search_sync ON community;
CREATE TRIGGER community_search_sync
AFTER INSERT OR UPDATE OR DELETE ON community
FOR EACH ROW EXECUTE FUNCTION search_sync_community();

------------------------------------------------------------------- users → search_documents

-- Syncs public user fields (simple dictionary, no email/password_hash) and propagates username renames.
CREATE OR REPLACE FUNCTION search_sync_user()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM search_documents WHERE doc_type = 'user' AND doc_id = OLD.id::text;
        RETURN NULL;
    END IF;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
    ) VALUES (
        'user', NEW.id::text, NULL, NULL, NULL, NEW.id, NEW.username::text,
        NEW.username::text, NULL, NULL,
        setweight(to_tsvector('simple', coalesce(NEW.username::text, '')), 'A'),
        NEW.karma, 0, 0, NEW.created_at, false
    )
    ON CONFLICT (doc_type, doc_id) DO UPDATE SET
        author_name = EXCLUDED.author_name,
        title       = EXCLUDED.title,
        tsv         = EXCLUDED.tsv,
        score       = EXCLUDED.score,
        created_at  = EXCLUDED.created_at;

    IF TG_OP = 'UPDATE' AND NEW.username IS DISTINCT FROM OLD.username THEN
        UPDATE search_documents
           SET author_name = NEW.username::text
         WHERE author_id = NEW.id
           AND doc_type <> 'user';
    END IF;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS users_search_sync ON users;
CREATE TRIGGER users_search_sync
AFTER INSERT OR UPDATE OF username, karma OR DELETE ON users
FOR EACH ROW EXECUTE FUNCTION search_sync_user();

------------------------------------------------------------------------------- full rebuild

-- Truncates and rebuilds search_documents from live public source rows without touching embedding tables.
CREATE OR REPLACE FUNCTION search_reindex()
RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE
    v_count BIGINT;
BEGIN
    TRUNCATE search_documents;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
    )
    SELECT 'post', p.id::text, NULL, p.community_id, c.name::text, p.user_id, coalesce(u.username::text, '[deleted]'),
           p.title, p.body, p.url,
           search_tsv(p.title, c.name::text, coalesce(p.body, '') || ' ' || coalesce(p.url, '')),
           p.score, p.comment_count,
           coalesce(p.hot_score, search_reddit_hot(p.score, p.created_at)),
           p.created_at, coalesce(c.is_nsfw, false)
      FROM posts p
      JOIN community c ON c.id = p.community_id
      LEFT JOIN users u ON u.id = p.user_id
     WHERE c.visibility = 'public';

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
    )
    SELECT 'comment', cm.id::text, cm.post_id::text, p.community_id, c.name::text, cm.user_id,
           coalesce(u.username::text, '[deleted]'), NULL, cm.body, NULL,
           search_tsv('', c.name::text, cm.body),
           cm.score, 0, search_reddit_hot(cm.score, cm.created_at), cm.created_at,
           coalesce(c.is_nsfw, false)
      FROM comments cm
      JOIN posts p ON p.id = cm.post_id
      JOIN community c ON c.id = p.community_id
      LEFT JOIN users u ON u.id = cm.user_id
     WHERE cm.deleted_at IS NULL
       AND c.visibility = 'public';

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
    )
    SELECT 'community', c.id::text, NULL, c.id, c.name::text, c.creator, NULL,
           c.name::text, c.title || ' ' || coalesce(c.description, ''), NULL,
           setweight(to_tsvector('simple', coalesce(c.name::text, '')), 'A')
               || setweight(to_tsvector('english', coalesce(c.title, '')), 'A')
               || setweight(to_tsvector('english', coalesce(c.description, '')), 'C'),
           c.member_count, 0, 0, c.created_at, coalesce(c.is_nsfw, false)
      FROM community c
     WHERE c.visibility = 'public';

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, tsv, score, comment_count, hot_score, created_at, is_nsfw
    )
    SELECT 'user', u.id::text, NULL, NULL, NULL, u.id, u.username::text,
           u.username::text, NULL, NULL,
           setweight(to_tsvector('simple', coalesce(u.username::text, '')), 'A'),
           u.karma, 0, 0, u.created_at, false
      FROM users u;

    SELECT count(*) INTO v_count FROM search_documents;
    RETURN v_count;
END;
$$;
