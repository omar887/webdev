-- 0006_search_users.sql
-- Adds lexical + trigram search for public user profiles (`doc_type = 'user'`).
-- Privacy: indexes ONLY username, karma, and created_at — never email or password_hash.
-- Safe to re-run.

-- 1. Expand doc_type CHECK constraint to allow 'user'
DO $$
DECLARE
    v_constraint TEXT;
BEGIN
    SELECT c.conname INTO v_constraint
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
     WHERE t.relname = 'search_documents'
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) ILIKE '%doc_type%';

    IF v_constraint IS NOT NULL THEN
        EXECUTE format('ALTER TABLE search_documents DROP CONSTRAINT %I', v_constraint);
    END IF;
END;
$$;

ALTER TABLE search_documents
    ADD CONSTRAINT search_documents_doc_type_check
    CHECK (doc_type IN ('post', 'comment', 'community', 'user'));

-- 2. Sync users into search_documents (public profile row + username propagation on posts/comments)
CREATE OR REPLACE FUNCTION search_sync_user()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM search_documents
         WHERE doc_type = 'user' AND doc_id = OLD.id::text;
        RETURN NULL;
    END IF;

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
    ) VALUES (
        'user', NEW.id::text, NULL, NULL, NULL, NEW.id, NEW.username::text,
        NEW.username::text, NULL, NULL, NULL::text,
        setweight(to_tsvector('english', coalesce(NEW.username::text, '')), 'A'),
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

-- 3. Update full rebuild to include users alongside public posts, comments, and communities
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

    INSERT INTO search_documents (
        doc_type, doc_id, post_id, community_id, community_name, author_id, author_name,
        title, body, url, flair, tsv, score, comment_count, hot_score, created_at, is_nsfw
    )
    SELECT 'user', u.id::text, NULL, NULL, NULL, u.id, u.username::text,
           u.username::text, NULL, NULL, NULL::text,
           setweight(to_tsvector('english', coalesce(u.username::text, '')), 'A'),
           u.karma, 0, 0, u.created_at, false
      FROM users u;

    SELECT count(*) INTO v_count FROM search_documents;
    RETURN v_count;
END;
$$;
