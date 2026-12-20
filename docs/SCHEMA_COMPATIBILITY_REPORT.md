# Schema Compatibility Report

This report compares the live Neon Postgres 18 database (`neondb`) against the original local reference migrations (`0001_base.sql` and `0002_search.sql`), and documents how `0004_search_neon_compat.sql` and `0005_search_embeddings.sql` reconcile all differences without altering or dropping any production columns.

## Live Neon Database Snapshot (`neondb`)

- **Postgres:** 18 (Neon)
- **Installed extensions:** `citext` 1.8, `pg_trgm` 1.6, `pgcrypto` 1.4, `vector` (`pgvector`) 0.8.7
- **Available extensions:** `lakebase_text` 0.1.3
- **Existing auxiliary tables:** `post_embeddings` (`post_id: uuid!`, `embedding: vector(768)!`), `schema_migrations(filename, applied_at)`
- **Row counts at inspection:** 20 `users`, 5 `community`, 100 `posts`, 300 `comments`

## Schema Comparison

| Table / Area | `0001_base.sql` / `0002_search.sql` Assumption | Live Neon Schema (`neondb`) | Resolution |
| --- | --- | --- | --- |
| `users.password` | `password` column | `password_hash` (no `password`) | Not referenced by search index; left untouched. |
| `users.deleted_at` | Present (`TIMESTAMPTZ`) | Absent | Not referenced by search index; added `users_search_sync` trigger on `UPDATE OF username` to keep `search_documents.author_name` current. |
| `users` extra columns | — | `banner_url: text`, `isadmin: bool` | Left untouched. |
| `community.deleted_at` | Not present | Not present | Uses `community.visibility` for public/private filtering. |
| `community.visibility` | Checked only in `search_reindex()` for `community` rows | `visibility: text!` on all communities | Enforced in `search_sync_post()`, `search_sync_comment()`, `search_sync_community()`, and `search_reindex()`. Any community with `visibility <> 'public'` and all its posts/comments are excluded and purged from `search_documents`. Transitioning back to `'public'` automatically backfills its posts and comments. |
| `posts.id` | `UUID` | `UUID!` | Stored in `search_documents.doc_id` as `id::text`. |
| `posts.comm_id` vs `posts.community_id` | `comm_id` | `community_id: int8!` | `0004_search_neon_compat.sql` replaces triggers and `search_reindex()` to use `posts.community_id`. |
| `posts.deleted_at` | Present (`TIMESTAMPTZ`) | Absent | Removed `deleted_at` checks on `posts` in `search_sync_post()` and `search_reindex()`. |
| `posts.flair` | Present (`TEXT`) | Absent | Populated as `NULL::text` in `search_documents.flair`. |
| `posts.hot_score` | `DOUBLE PRECISION NOT NULL DEFAULT 0` | `float8` (nullable) | Coalesced with `search_reddit_hot(score, created_at)` in triggers and `search_reindex()`. |
| `posts` extra columns | — | `search_vec: tsvector` | Left untouched. Search index continues to maintain its own weighted `search_documents.tsv`. |
| `comments` | `id`, `post_id: uuid`, `user_id`, `parent_id`, `body`, `score`, `deleted_at`, `created_at` | Matches, plus `path: ltree!`, `depth: int2!` | Extra columns left untouched. Comment hot score uses `search_reddit_hot(score, created_at)`. |
| `reddit_hot()` function | Defined in `0001_base.sql` | May be absent or have a different signature when `0001_base.sql` is skipped | `0004_search_neon_compat.sql` defines `search_reddit_hot(score INT, created_at TIMESTAMPTZ)` so it never conflicts with any existing function signature. |
| Vector search / `pgvector` | Not present in `0002_search.sql` | `vector` 0.8.7 installed; `post_embeddings` (768d) already exists | `0005_search_embeddings.sql` adds an additive `search_embeddings` table (`vector(384)`, HNSW cosine index, FK to `search_documents` with `ON DELETE CASCADE`) without touching `post_embeddings`. |

## Migration Strategy

1. **`migrate.js`** checks whether core tables (`users`, `community`, `posts`, `comments`) already exist in `public`.
   - On the live Neon database (where they already exist), `0001_base.sql` is skipped automatically.
   - Subsequent migrations run in filename order: `0002_search.sql`, `0004_search_neon_compat.sql`, `0005_search_embeddings.sql` (and `0003_search_bm25.optional.sql` if `--optional` is passed).
   - If a local Postgres instance lacks `pgvector`, `0005_search_embeddings.sql` logs a warning and continues unless `--require-vector` is specified.
2. **`0004_search_neon_compat.sql`** is fully idempotent and updates only `search_documents`, its indexes, helper functions, and triggers on `posts`, `comments`, `community`, and `users`.
3. **`0005_search_embeddings.sql`** is fully idempotent and adds `search_embeddings` for hybrid semantic + lexical search.
4. **No destructive DDL** is performed on any existing production table or column.
