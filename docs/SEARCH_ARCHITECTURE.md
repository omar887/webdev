# Search architecture and integration plan

Status: implemented on branch `search-engine` (server + client vertical slice).
Research and engine comparison: `docs/SEARCH_RESEARCH.md`.

## 1. What this repository is today

Scouted from `main` and the feature branches (`posts`, `comments`, `subreddit`,
`authentication*`):

```
webdev/
├─ client/                 Vite + React 19, react-router-dom 7, TanStack Query 5, zustand, axios
│  └─ src/api/axios.js     shared axios instance, baseURL http://localhost:5173, withCredentials
├─ server/                 Express 5 (CommonJS), bcrypt, cookie-parser, cors, dotenv, jsonwebtoken
│  ├─ Authentication/      JWT issue/verify, expects cookies.accesstoken, req.user.{id,isadmin}
│  ├─ Database_scripts/    intended home for SQL/query modules (*_scripts.js), currently empty
│  ├─ Endpoints/           one file per resource, currently empty placeholders
│  └─ Endpoints/endpoindts.md   intended endpoint contract, empty
└─ package.json            a stray root dependency list (axios/express/jwt) — not a workspace
```

Reality check, so nobody plans around files that do not exist:

- `server/package.json` points at `app.js`, but **there is no `server/app.js`** on `main`.
- `server/Endpoints/*` are **zero-byte placeholders**. `posts_endpoints.js` only exists on
  `origin/posts`; `comments.js` only on `origin/comments`. The `subreddit` branch has no code at all.
- `posts_endpoints.js` (on `origin/posts`) calls `app.use`/`app.get` before `app` is defined and
  passes a never-imported `auth` middleware, so it cannot run as committed. Its **payload shape**
  is still the de-facto contract:
  - `POST /posts` body `{ comm_id, title, image_url }`, author from `req.user.user_id`
  - `GET /posts/:postid`, `PATCH /posts/:postid` `{ title, image_url }`, `DELETE /posts/:postid`
  - errors are always `{ error: "<message>" }` with `400/401/403/404/500`
  - a post entity is `{ comm_id, user_id, title, image_url }`
- `comments.js` (on `origin/comments`) defines a comment DTO:
  `{ id, username, body, created_at, upvotes }` — note `upvotes` in the response while the table
  stores `score`.
- Auth: access token in an httpOnly `accesstoken` cookie, 15 min; refresh token 7 days; client
  refreshes on `401` with `{ error: "expired" }` and replays the request.
- No ORM, no migration runner, no SQL layer, no root workspace. `pg` is **not** a dependency yet.

Consequences adopted by this branch:

- Search is additive: it does not modify the auth modules or the resource endpoint files.
- It follows the existing conventions rather than inventing new ones: CommonJS, `dotenv`,
  `pool.query`, `{ error }` responses, `*_scripts.js` for SQL, axios + TanStack Query on the client.
- The missing `server/app.js` is created (minimal: JSON, cookies, CORS, mount search router)
  because without it nothing in the repo can be started.
- `server/Endpoints/endpoindts.md` is filled with the search contract instead of leaving another
  empty file.

## 2. Design in one picture

```
React                          Express                        Postgres (Neon)
─────                          ───────                        ───────────────
SearchBar (debounced 250 ms)   GET /api/search                search_documents  (index table)
SearchPage  useQuery/          ├─ parse query  ─┐             ├─ tsv tsvector (weighted)
  useInfiniteQuery             ├─ ranker       ├─ search_scripts.js
                             │                 └─ pool.query ─┤ GIN(tsv)
axios (withCredentials)        GET /api/search/suggest         ├─ GIN(title gin_trgm_ops)
  → refresh-on-401             └─ trigram/prefix suggestions   └─ (optional) lakebase_bm25
                                                               ▲
                                        triggers keep it in sync┘
                                     posts / comments / community  (source of truth)
```

The index is **derived**, never authoritative: `search_documents` is rebuilt by triggers from
`posts`, `comments` and `community`. If the index is wrong, `SELECT search_reindex();` rebuilds it.
That is the same relationship Reddit has between its database and Solr, and it means swapping in
Meilisearch later means feeding it this table instead of rewriting endpoints.

## 3. Schema

`server/Database_scripts/migrations/0001_base.sql` — the minimum source-of-truth schema the search
index needs, in the repository's naming (`comm_id`, `user_id`, `title`, `image_url`,
`community`, `user_interaction_posts` with `voted`):

- `users(id, username, email, password, karma, created_at)`
- `community(id, name, title, description, creator, image, is_nsfw, member_count, created_at)`
- `posts(id uuid, comm_id, user_id, type, title, body, url, image_url, flair, score,
  comment_count, hot_score, created_at, deleted_at)`
- `comments(id, post_id, user_id, parent_id, body, score, created_at, deleted_at)`
- `user_interaction_posts(user_id, post_id, voted)` with a score-delta trigger
- `POSTS` / `COMMENTS` / `COMMUNITY` triggers push changes into `search_documents`

> If the database handed over already has these tables, skip `0001` and apply `0002` — it only
> adds the search objects. Column names are the one thing to check: `0001` uses `comm_id`,
> `image_url` and `flair` because `posts_endpoints.js` on `origin/posts` does.

`server/Database_scripts/migrations/0002_search.sql` — the engine:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE TABLE search_documents (
  doc_type      TEXT    NOT NULL CHECK (doc_type IN ('post','comment','community')),
  doc_id        TEXT    NOT NULL,          -- uuid for posts, bigint text for the others
  community_id  BIGINT,
  community_name TEXT,
  author_id     BIGINT,
  author_name   TEXT,
  title         TEXT,
  body          TEXT,
  tsv           TSVECTOR NOT NULL,
  score         INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  hot_score     DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL,
  is_nsfw       BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (doc_type, doc_id)
);

CREATE INDEX search_documents_tsv    ON search_documents USING GIN (tsv);
CREATE INDEX search_documents_title  ON search_documents USING GIN (title gin_trgm_ops);
CREATE INDEX search_documents_scope  ON search_documents (doc_type, community_id, created_at DESC);
```

Weighting inside `tsv` (this is the "relative rarity" half of Reddit's relevance):

```
setweight(to_tsvector('english', coalesce(title,'')), 'A') ||
setweight(to_tsvector('english', coalesce(community_name,'')), 'B') ||
setweight(to_tsvector('english', coalesce(body,'')),     'C')
```

`A/B/C` are consumed by `ts_rank_cd(tsv, query, {0.2, 0.4, 0.6, 1.0})` in the native path, so a
title hit outweighs a body hit. BM25 gets the same weights because they are baked into `tsv`.

`server/Database_scripts/migrations/0003_search_bm25.optional.sql` — optional:

```sql
CREATE EXTENSION IF NOT EXISTS lakebase_text;
CREATE INDEX search_documents_bm25 ON search_documents USING lakebase_bm25 (tsv)
  WITH (default_limit = 200);
```

Apply it only if the Neon project exposes `lakebase_text`; otherwise the API runs the native
ranker. `SEARCH_RANKER=bm25` opts in, `native` forces `ts_rank_cd`.

## 4. Pipeline

1. **Parse** (`parseSearchQuery` in `server/Database_scripts/search_scripts.js`, mirrored by the
   contract in `server/Endpoints/endpoindts.md`)
   - pulls out `subreddit:`/`community:`, `author:`, `flair:`, `site:`, `self:`, `type:`,
     `title:`, `selftext:`, `url:` including quoted values;
   - strips them from the free text, which is handed to `websearch_to_tsquery` so quotes, `OR`
     and `-term` work the way Reddit users expect; bare `AND/OR/NOT` are upper-cased because
     Reddit's operators are case-sensitive while Postgres only accepts upper-case;
   - a `subreddit:` operator becomes a hard `community_name` filter, which is Reddit's behaviour.
2. **Retrieve** — `tsv @@ query` against `search_documents`, scoped by `doc_type`,
   `community_name`, `author_name`, `is_nsfw`, and a `timeframe` window. `title:`/`selftext:`
   are applied as an extra `tsv @@` against the same column with the field weight filter
   approximated by ranking weight (documented limitation).
3. **Re-rank** — one CTE produced the candidate window; a second CTE normalizes features and
   blends them (this is the Learning-to-Rank structure Reddit described, with fixed weights):

   ```
   rel       = text_rank / max(text_rank) over candidates      -- BM25 or ts_rank_cd
   votes     = percent_rank() over (order by score)
   comments  = percent_rank() over (order by comment_count)
   recency   = percent_rank() over (order by created_at)
   final     = 0.60*rel + 0.15*votes + 0.10*comments + 0.15*recency
   ```

   Percentile normalization makes the weights scale-free, so a thread with 3 000 points does not
   swamp one with 300. Weights live in one place in `search_scripts.js`.
4. **Non-relevance sorts** bypass the blend and use the stable key directly:
   `hot` → `hot_score`, `top` → `score`, `new` → `created_at`, `comments` → `comment_count`,
   each with `doc_id` as the tiebreak.
5. **Recall fallback** — if the strict `AND` query returns zero rows, the same terms are re-run
   with `OR` semantics (`plainto_tsquery` text with `&` rewritten to `|`). This is the 60 %-more-
   results behaviour Reddit shipped in 2022. Flagged in the response as `"relaxed": true`.
6. **Highlight** — `ts_headline('english', body, query, 'StartSel=<mark>,StopSel=</mark>,MaxWords=35')`
   on the top-level select only, so snippets cost one pass over the returned page.
7. **Paginate** — keyset cursor `base64url(JSON({ k, i }))` on `(sort_key, doc_id)`. No `OFFSET`.
   Candidate window is capped at 1 000 rows; deeper reading requires narrowing the query, which is
   the same practical ceiling Reddit's listings have. `next_cursor` is `null` when exhausted.
8. **Cache** — suggestions are cached in-process for 30 s (Map + TTL) because they are hit on every
   keystroke. No Redis dependency.

## 5. HTTP contract

Full detail in `server/Endpoints/endpoindts.md`. Summary:

```
GET /api/search
  q          phrase + operators (required, max 256 chars)
  type       posts | comments | communities | all        default posts
  sort       relevance | hot | top | new | comments      default relevance
  t          hour | day | week | month | year | all      default all
  community  community name (hard filter)
  limit      1..50                                       default 25
  cursor     opaque next_cursor from the previous page

GET /api/search/suggest
  q          prefix / partial word (required, max 64)
  limit      1..10                                       default 6
```

Success envelope:

```json
{
  "query": {
    "raw": "kitten subreddit:cats author:ana",
    "text": "kitten",
    "filters": { "community": "cats", "author": "ana" },
    "type": "posts",
    "sort": "relevance",
    "timeframe": "all"
  },
  "sort_served": "relevance",
  "ranker": "native",
  "relaxed": false,
  "took_ms": 14,
  "results": [
    {
      "id": "018f...",
      "type": "post",
      "title": "My kitten learned to open doors",
      "snippet": "…<mark>kitten</mark> learned…",
      "community": { "id": 3, "name": "cats" },
      "author": { "id": 42, "username": "ana" },
      "score": 132,
      "comment_count": 18,
      "created_at": "2026-11-30T10:11:12.000Z",
      "hot_score": 4512.7,
      "rank": 0.8723,
      "permalink": "/posts/018f..."
    }
  ],
  "next_cursor": "eyJrIjo...=="
}
```

Errors stay in the repo's shape: `{ "error": "Query is required" }` with `400`; `500` for
unexpected failures, with the stack logged server-side only.

## 6. Integration steps

Already done on `search-engine`:

1. `server/db.js` — `pg` pool from `DATABASE_URL`, matching `server/db.ts` on the auth branch.
2. `server/Database_scripts/migrations/*` + `server/scripts/migrate.js` — ordered SQL runner.
3. `server/Database_scripts/search_scripts.js` — parser, SQL, ranker switch, cursor codec.
4. `server/Endpoints/search_endpoints.js` — router, validation, timing, error mapping.
5. `server/app.js` — express app, CORS for `http://localhost:5173` with credentials, mounts
   `/api/search` and `/health`.
6. `client/src/api/search.js` — calls the shared axios instance, so the 401→refresh interceptor
   keeps working.
7. `client/src/components/SearchBar.jsx` + `client/src/pages/SearchPage.jsx` — debounced input,
   type/sort/timeframe controls, infinite results, suggestion dropdown.
8. `client/src/App.jsx` — routes `/` (existing page) and `/search`.

To go live, in order:

```bash
cd server
npm install                 # adds pg
cp .env.example .env        # DATABASE_URL, DATABASE_URL_UNPOOLED, SEARCH_RANKER
npm run db:migrate          # 0001 → 0002 (+ 0003 if lakebase_text exists)
npm run db:reindex          # build search_documents from existing rows
npm run db:verify           # parser + query smoke test, prints EXPLAIN plans
npm run dev                 # http://localhost:3000
cd ../client && npm run dev # http://localhost:5173/search
```

## 7. Known limits and phase 2

- **Field operators are filters, not scopes.** `title:cats` ranks the whole document; true
  field-scoped ranking needs one `tsvector` per field or `pg_search`-style column weighting.
- **No stemming control per language.** `english` config only, matching the rest of the project.
- **Comment search attaches to the post's community**, not its own metadata — enough for
  "search comments", not enough for "comments by user X".
- **Ranking is static.** A `search_clicks` table logging `(query_hash, doc_type, doc_id, position,
  clicked)` is the natural next step; the candidate CTE already isolates where its feature would
  plug in.
- **NSFW is not gated per viewer** beyond the `is_nsfw` filter the caller passes; wire it to the
  user's setting when the auth branch lands on `main`.
- **The base migration assumes the `origin/posts` field names.** If the handed-over database uses
  `subreddit_id`/`author_id` (the vault project's older schema), rename in the trigger functions
  in `0002` — the search table and API do not change.
