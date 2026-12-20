-- 0004_search_neon_compat.sql
-- Reconciles the derived search index (search_documents) triggers and rebuild function
-- with the live Neon Postgres 18 schema (`neondb`), without altering or dropping any
-- existing columns on users, community, posts, or comments.
--
-- Key differences handled:
--   * posts.community_id (instead of posts.comm_id)
--   * posts has no deleted_at and no flair (flair stored as NULL::text)
--   * posts.hot_score is nullable (falls back to search_reddit_hot(score, created_at))
--   * community.visibility <> 'public' is excluded from search_documents (no leakage)
--   * users.username renames propagate to search_documents.author_name
--
-- Idempotent: safe to re-run.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Self-contained hot score helper so we never conflict with any existing reddit_hot signature.
CREATE OR REPLACE FUNCTION search_reddit_hot(score INT, created_at TIMESTAMPTZ)
RETURNS DOUBLE PRECISION LANGUAGE sql IMMUTABLE AS $$
    SELECT ln(GREATEST(ABS(score), 1)::double precision)
         + (extract(epoch FROM created_at) / 45000.0);
$$;

-- Ensure search_tsv exists (idempotent if 0002_search.sql already ran).
CREATE OR REPLACE FUNCTION search_tsv(p_title TEXT, p_community TEXT, p_body TEXT)
RETURNS TSVECTOR LANGUAGE sql IMMUTABLE AS $$
    SELECT setweight(to_tsvector('english', coalesce(p_title, '')),     'A')
        || setweight(to_tsvector('english', coalesce(p_community, '')), 'B')
        || setweight(to_tsvector('english', coalesce(p_body, '')),     'C');
$$;

CREATE TABLE IF NOT EXISTS search_documents (
    doc_type       TEXT NOT NULL CHECK (doc_type IN ('post', 'comment', 'community')),
    doc_id         TEXT NOT NULL,
    post_id        TEXT,
    community_id   BIGINT,
    community_name TEXT,
    author_id      BIGINT,
    author_name    TEXT,
    title          TEXT,
    body           TEXT,
    url            TEXT,
    flair          TEXT,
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

------------------------------------------------------------------ posts → search_documents

CREATE OR REPLACE FUNCTION search_sync_post()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_community_name TEXT;
    v_visibility     TEXT;
    v_is_nsfw        BOOLEAN;
    v_author_name    TEXT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM search_documents WHERE doc_type = 'post' AND doc_id = OLD.id::text;
        DELETE FROM search_documents WHERE doc_type = 'comment' AND post_id = OLD.id::text;
        RETURN NULL;
    END IF;

    SELECT c.name::text, c.visibility, c.is_nsfw, u.username::text
      INTO v_community_name, v_visibility, v_is_nsfw, v_author_name
      FROM community c
      JOIN users u ON u.id = NEW.user_id
     WHERE c.id = NEW.community_id;

    IF NOT FOUND OR v_visibility <> 'public' THEN
        DELETE FROM search_documents WHERE doc_type = 'post' AND doc_id = NEW.id::text;
        DELETE FROM search_documents WHERE doc_type = 'comment' AND post_id = NEW.id::text;
        RETURN NULL;
    END IF;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
    ) VALUES (
        'post', NEW.id::text, NULL, NEW.community_id, v_community_name, NEW.user_id, v_author_name,
        NEW.title, NEW.body, NEW.url, NULL::text,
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
        flair          = EXCLUDED.flair,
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

CREATE OR REPLACE FUNCTION search_sync_comment()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
    v_community_id   BIGINT;
    v_community_name TEXT;
    v_visibility     TEXT;
    v_is_nsfw        BOOLEAN;
    v_author_name    TEXT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM search_documents WHERE doc_type = 'comment' AND doc_id = OLD.id::text;
        RETURN NULL;
    END IF;

    IF NEW.deleted_at IS NOT NULL THEN
        DELETE FROM search_documents WHERE doc_type = 'comment' AND doc_id = NEW.id::text;
        RETURN NULL;
    END IF;

    SELECT p.community_id, c.name::text, c.visibility, c.is_nsfw, u.username::text
      INTO v_community_id, v_community_name, v_visibility, v_is_nsfw, v_author_name
      FROM posts p
      JOIN community c ON c.id = p.community_id
      JOIN users u ON u.id = NEW.user_id
     WHERE p.id = NEW.post_id;

    IF NOT FOUND OR v_visibility <> 'public' THEN
        DELETE FROM search_documents WHERE doc_type = 'comment' AND doc_id = NEW.id::text;
        RETURN NULL;
    END IF;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
    ) VALUES (
        'comment', NEW.id::text, NEW.post_id::text, v_community_id, v_community_name,
        NEW.user_id, v_author_name, NULL, NEW.body, NULL, NULL::text,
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

------------------------------------------------------------ community → search_documents

CREATE OR REPLACE FUNCTION search_sync_community()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' OR NEW.visibility <> 'public' THEN
        DELETE FROM search_documents WHERE community_id = COALESCE(OLD.id, NEW.id);
        RETURN NULL;
    END IF;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
    ) VALUES (
        'community', NEW.id::text, NULL, NEW.id, NEW.name::text, NEW.creator, NULL,
        NEW.name::text, NEW.title || ' ' || coalesce(NEW.description, ''), NULL, NULL::text,
        search_tsv(NEW.name::text || ' ' || NEW.title, NEW.name::text, NEW.description),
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

    -- Backfill posts and comments when a community becomes public.
    IF TG_OP = 'UPDATE' AND OLD.visibility <> 'public' AND NEW.visibility = 'public' THEN
        INSERT INTO search_documents (
            doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
            title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
        )
        SELECT 'post', p.id::text, NULL, p.community_id, NEW.name::text, p.user_id, u.username::text,
               p.title, p.body, p.url, NULL::text,
               search_tsv(p.title, NEW.name::text, coalesce(p.body, '') || ' ' || coalesce(p.url, '')),
               p.score, p.comment_count,
               coalesce(p.hot_score, search_reddit_hot(p.score, p.created_at)),
               p.created_at, coalesce(NEW.is_nsfw, false)
          FROM posts p
          JOIN users u ON u.id = p.user_id
         WHERE p.community_id = NEW.id
        ON CONFLICT (doc_type, doc_id) DO UPDATE SET
            community_id   = EXCLUDED.community_id,
            community_name = EXCLUDED.community_name,
            author_id      = EXCLUDED.author_id,
            author_name    = EXCLUDED.author_name,
            title          = EXCLUDED.title,
            body           = EXCLUDED.body,
            url            = EXCLUDED.url,
            flair          = EXCLUDED.flair,
            tsv            = EXCLUDED.tsv,
            score          = EXCLUDED.score,
            comment_count  = EXCLUDED.comment_count,
            hot_score      = EXCLUDED.hot_score,
            created_at     = EXCLUDED.created_at,
            is_nsfw        = EXCLUDED.is_nsfw;

        INSERT INTO search_documents (
            doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
            title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
        )
        SELECT 'comment', cm.id::text, cm.post_id::text, p.community_id, NEW.name::text, cm.user_id,
               u.username::text, NULL, cm.body, NULL, NULL::text,
               search_tsv('', NEW.name::text, cm.body),
               cm.score, 0, search_reddit_hot(cm.score, cm.created_at), cm.created_at,
               coalesce(NEW.is_nsfw, false)
          FROM comments cm
          JOIN posts p ON p.id = cm.post_id
          JOIN users u ON u.id = cm.user_id
         WHERE p.community_id = NEW.id
           AND cm.deleted_at IS NULL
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

---------------------------------------------------------------- users → search_documents

CREATE OR REPLACE FUNCTION search_sync_user()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.username IS DISTINCT FROM OLD.username THEN
        UPDATE search_documents
           SET author_name = NEW.username::text
         WHERE author_id = NEW.id;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS users_search_sync ON users;
CREATE TRIGGER users_search_sync
AFTER UPDATE OF username ON users
FOR EACH ROW EXECUTE FUNCTION search_sync_user();

----------------------------------------------------------------------- full rebuild

CREATE OR REPLACE FUNCTION search_reindex()
RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE
    v_count BIGINT;
BEGIN
    TRUNCATE search_documents CASCADE;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
    )
    SELECT 'post', p.id::text, NULL, p.community_id, c.name::text, p.user_id, u.username::text,
           p.title, p.body, p.url, NULL::text,
           search_tsv(p.title, c.name::text, coalesce(p.body, '') || ' ' || coalesce(p.url, '')),
           p.score, p.comment_count,
           coalesce(p.hot_score, search_reddit_hot(p.score, p.created_at)),
           p.created_at, coalesce(c.is_nsfw, false)
      FROM posts p
      JOIN community c ON c.id = p.community_id
      JOIN users u ON u.id = p.user_id
     WHERE c.visibility = 'public';

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
    )
    SELECT 'comment', cm.id::text, cm.post_id::text, p.community_id, c.name::text, cm.user_id,
           u.username::text, NULL, cm.body, NULL, NULL::text,
           search_tsv('', c.name::text, cm.body),
           cm.score, 0, search_reddit_hot(cm.score, cm.created_at), cm.created_at,
           coalesce(c.is_nsfw, false)
      FROM comments cm
      JOIN posts p ON p.id = cm.post_id
      JOIN community c ON c.id = p.community_id
      JOIN users u ON u.id = cm.user_id
     WHERE cm.deleted_at IS NULL
       AND c.visibility = 'public';

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
    )
    SELECT 'community', c.id::text, NULL, c.id, c.name::text, c.creator, NULL,
           c.name::text, c.title || ' ' || coalesce(c.description, ''), NULL, NULL::text,
           search_tsv(c.name::text || ' ' || c.title, c.name::text, c.description),
           c.member_count, 0, 0, c.created_at, coalesce(c.is_nsfw, false)
      FROM community c
     WHERE c.visibility = 'public';

    SELECT count(*) INTO v_count FROM search_documents;
    RETURN v_count;
END;
$$;
