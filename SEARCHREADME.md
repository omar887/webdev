# SEARCHREADME — search engine architecture

Branch: `search-engine`. Everything here is additive: no existing endpoint, auth module or page was
changed in behaviour. Deep detail lives in `docs/SEARCH_ARCHITECTURE.md`; the Reddit evidence and
the engine comparison that produced this design are in `docs/SEARCH_RESEARCH.md`.

## What it is

A Reddit-shaped search engine built entirely on the Postgres database the app already has — no
second datastore, no search service, no new infrastructure. It covers posts, comments and
communities, supports Reddit's operators (`subreddit:`, `author:`, `flair:`, `site:` …) and
Reddit's sorts (`relevance`, `hot`, `top`, `new`, `comments`), and serves both the `/search` page
and a keystroke-level suggestion endpoint.

## Why Postgres and not Solr / Meilisearch / OpenSearch

Reddit itself runs a Postgres-primary + Solr-index topology. We keep the same *shape* (a derived
index that is never the source of truth) but put the index inside Postgres, because:

- full-text search, `ts_headline` snippets and trigram typo-tolerance are already in core
  Postgres — nothing to install or operate;
- Neon retired ParadeDB `pg_search` on 2026-09-21 and replaced it with `lakebase_text` (BM25),
  which this branch uses when the project exposes it and falls back from when it does not;
- one connection string, one migration run, one backup story, for a codebase that is still a
  scaffold.

Swapping in Meilisearch later means feeding it the `search_documents` table — the endpoints, the
ranking contract and the client stay exactly as they are. That is the reason the index is a
separate derived table rather than GIN indexes hung directly off `posts`.

## The pipeline, one line each

```
parse  →  retrieve  →  re-rank  →  relax if empty  →  highlight  →  keyset paginate
```

1. **Parse** — `parseSearchQuery()` splits operators out of the free text, keeps quoted values,
   upper-cases bare `AND/OR/NOT` (Postgres only accepts upper-case; Reddit's are case-sensitive),
   and hands the remaining text to `websearch_to_tsquery`, so quoted phrases and `-term` behave
   the way Reddit users expect.
2. **Retrieve** — `tsv @@ query` over `search_documents`, filtered by type, community, author and
   timeframe. Candidate window capped at 1 000 rows.
3. **Re-rank** — percentile-normalised blend, so popularity cannot swamp relevance:

   ```
   final = 0.60·text_rank + 0.15·votes + 0.10·comments + 0.15·recency
   ```

   Percentiles (`percent_rank()`) make the weights scale-free: 3 000 points does not outrank
   every text match. Weights live in one place — `WEIGHTS` in `search_scripts.js`.
4. **Relax** — if strict `AND` returns nothing, the same terms re-run with `OR` semantics and the
   response says `"relaxed": true`. This is the 2022 Reddit behaviour that widened results when a
   query was too narrow.
5. **Highlight** — `ts_headline` with `StartSel=<mark>`, applied only to the returned page.
6. **Paginate** — keyset cursor `(sort_key, doc_id)`, base64url-encoded. No `OFFSET`, no drift
   when rows are inserted mid-scroll.

## Schema

`server/Database_scripts/migrations/`

| file | adds |
| --- | --- |
| `0001_base.sql` | source-of-truth tables (`users`, `community`, `posts`, `comments`, `user_interaction_posts`) in the repo's naming — `comm_id`, `image_url`, `flair` |
| `0002_search.sql` | `search_documents` + weighted `tsv` + GIN / trigram / scope indexes + sync triggers + `search_reindex()` |
| `0003_search_bm25.optional.sql` | `lakebase_text` BM25 index over the same `tsv` |

`search_documents` is derived, never authoritative. Triggers on `posts`, `comments` and `community`
push every insert/update/soft-delete into it; `SELECT search_reindex();` rebuilds it from scratch if
it is ever wrong.

Weights are baked into the vector, so the native ranker and BM25 agree on what matters:

```
A title › B community name › C body
```

`ts_rank_cd('{0.1,0.2,0.4,1.0}'::float4[], tsv, query, 32)` — the weight array is the **first**
argument; passing it later is a hard error.

## API

```
GET /api/search
  q          free text + operators          required, ≤256 chars
  type       posts | comments | communities | all        default posts
  sort       relevance | hot | top | new | comments      default relevance
  t          hour | day | week | month | year | all      default all
  community  hard community filter
  author     hard author filter
  limit      1..50                                       default 25
  cursor     opaque next_cursor from the previous page

GET /api/search/suggest
  q          prefix / partial word          required, ≤64 chars
  limit      1..10                          default 6
```

Browse sorts (`hot`, `top`, `new`, `comments`) bypass the blend and order by the stable key with
`doc_id` as tiebreak. Errors keep the repo shape `{ "error": "…" }` with `400/404/500`. Full
request/response examples: `server/Endpoints/endpoindts.md`.

`snippet` contains only escaped text plus `<mark>` tags — that is the only reason the client may
render it with `dangerouslySetInnerHTML`.

## Files

```
server/
├─ app.js                                express app, CORS :5173 with credentials, /health, /api
├─ db.js                                 pg pool from DATABASE_URL
├─ Database_scripts/
│  ├─ migrations/0001…0003               schema, index, optional BM25
│  └─ search_scripts.js                  parser · SQL builder · ranker · cursor codec · suggest cache
├─ Endpoints/
│  ├─ search_endpoints.js                /search and /search/suggest
│  └─ endpoindts.md                      the API contract
└─ scripts/
   ├─ migrate.js                         ordered migration runner
   ├─ reindex.js                         rebuild index + VACUUM
   └─ verify_search.js                   acceptance test, prints EXPLAIN plans

client/src/
├─ api/search.js                         shared axios instance (401→refresh stays intact)
├─ components/SearchBar.jsx              debounced input + suggestion dropdown
└─ pages/SearchPage.jsx / .css           controls, infinite results, empty and error states
```

## Running it

```bash
cd server
npm install
cp .env.example .env        # DATABASE_URL, DATABASE_URL_UNPOOLED, SEARCH_RANKER=native|bm25
npm run db:migrate          # skip 0001 if the tables already exist
npm run db:reindex
npm run db:verify
npm run dev                 # :3000

cd ../client && npm run dev # :5173/search
```

`SEARCH_RANKER` defaults to `native` (`ts_rank_cd`, always available). Set `bm25` only after
applying `0003`.

## Verified / not verified

Verified without a database: `node --check` on every server file; parser cases (operators, quotes,
field-only queries, fallback); the full migration set, triggers, all five sorts, `ts_headline` and
keyset paging executed against PGlite (Postgres WASM); `vite build`; Express smoke tests (`/health`
200, missing query → 400, no DB → 503, unreachable DB → 500).

Not verified: anything against the real Neon database, because there is no `DATABASE_URL` yet. The
three `db:*` scripts are written to prove it in one pass once the key exists.

## Known limits

- Field operators are **filters**, not field-scoped ranking (needs one `tsvector` per field).
- `english` text configuration only.
- Comment documents inherit their post's community, not their own metadata.
- Ranking is static — a `search_clicks` table is the natural next step, and the candidate CTE is
  already the place its feature would plug in.
- NSFW is filtered only by what the caller passes; wire it to the viewer's setting when auth lands
  on `main`.
- `0001` assumes the `origin/posts` column names. If the handed-over schema uses
  `subreddit_id`/`author_id`, rename inside the `0002` trigger functions — the table and API do not
  change.
