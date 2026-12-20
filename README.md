# webdev

Reddit-style discussion app: Express 5 API (`server/`) and React 19 client (`client/`).

## Branches

| Branch | Contents |
| --- | --- |
| `main` | scaffold |
| `authentication` / `authentication-pass2` | JWT auth (access cookie 15 min, refresh 7 days) |
| `posts` | post CRUD endpoints (`comm_id`, `title`, `image_url`) |
| `comments` | comments endpoints |
| `search-engine` | full-text search (this branch) |

## Search

Architecture readme: [`SEARCHREADME.md`](SEARCHREADME.md). Design and evidence:
[`docs/SEARCH_ARCHITECTURE.md`](docs/SEARCH_ARCHITECTURE.md) and
[`docs/SEARCH_RESEARCH.md`](docs/SEARCH_RESEARCH.md). Endpoint contract:
[`server/Endpoints/endpoindts.md`](server/Endpoints/endpoindts.md).

Postgres is the search engine: a derived `search_documents` index (weighted `tsvector`, GIN)
kept in sync by triggers, ranked with BM25 (`lakebase_text`, optional) or `ts_rank_cd`, then
re-ranked with engagement and recency the way Reddit describes its relevance sort.

### Run it

```bash
cd server
cp .env.example .env        # set DATABASE_URL and DATABASE_URL_UNPOOLED
npm install
npm run db:migrate          # add -- --optional for the BM25 index
npm run db:reindex
npm run db:verify
npm run dev                 # http://localhost:3000

cd ../client
npm install
npm run dev                 # http://localhost:5173/search
```

`client/vite.config.js` proxies `/api` to `http://localhost:3000` (`API_ORIGIN` to override), so
the shared axios instance keeps its `http://localhost:5173` base URL and cookie handling.
