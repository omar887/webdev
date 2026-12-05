# Search research: what Reddit actually does, and what we can afford

Scope: the `webdev` app (Express 5 + React 19 + Neon Postgres). Goal: search that feels like
Reddit's — one box, relevance-first, with filters and five sorts — without adding a second
system of record.

## 1. Reddit's search surface (the behaviour we must mirror)

Reddit's own docs describe five searchable content types — **posts, communities, comments,
media, users** — and five sorts: **relevance (default), hot, top, new, comments**
([Reddit Help: filters and sorts](https://support.reddithelp.com/hc/en-us/articles/19695706914196-What-filters-and-sorts-are-available),
[How does Reddit search work](https://support.reddithelp.com/hc/en-us/articles/19695647891988-How-does-Reddit-search-work)).

Relevance is defined by Reddit as a blend of "the relative rarity of each word (biasing towards
words which are less common), age of the post, and number of votes and comments it has." That is
exactly: **IDF-weighted term match + document age + engagement**. Hot is recent engagement, top is
all-time engagement, new is chronological, comments is comment count.

Query syntax we should support (documented at
[Available search features](https://support.reddithelp.com/hc/en-us/articles/19696541895316-Available-search-features)):

| Operator | Meaning | Example |
| --- | --- | --- |
| `subreddit:` | restrict to a community | `subreddit:cats` (ours also accepts `community:`) |
| `author:` | post author | `author:reddit` |
| `flair:` | link flair text | `flair:cats` |
| `self:` | text post only | `self:true` |
| `selftext:` | match body only | `selftext:cats` |
| `site:` | submitted URL domain | `site:imgur.com` |
| `title:` | match title only | `title:cats` |
| `url:` | submitted URL | `url:cats` |

No space after the colon; multi-word values are quoted (`title:"kitten gif"`). `AND`, `OR`, `NOT`
are supported, **case-sensitive**, with parentheses
([operators write-up](https://redreplier.com/blog/reddit-search-operators)). Reddit also exposes
`sort` and `timeframe` as API parameters
([Devvit search docs](https://developers.reddit.com/docs/capabilities/server/reddit-api)).

Ranking history matters for the design:

- 2017: Reddit replaced its old search with a Solr-based stack ("Fusion"); response times fell
  from ~2.5 s to ~50 ms ([Upvoted: The Search for Better Search](https://redditinc.com/news/the-search-for-better-search-at-reddit)).
- 2022: looser matching (a query no longer needs 100 % of its terms to match) produced **60 % more
  results for previously empty queries**; popular queries were auto-sorted to newest; click data
  became a ranking signal ([Reddit blog](https://redditinc.com/blog/new-on-reddit-comment-search-improved-search-results-relevance-updated-search-design)).
- 2024: Reddit moved to **Learning to Rank** over Solr, with three feature families: query
  features, document features (age, upvotes, comments) and query-dependent features (per-field
  BM25, embedding similarity) ([r/RedditEng](https://www.reddit.com/r/RedditEng/comments/1985mnj/bringing_learning_to_rank_to_reddit_search)).

So the shape of "Reddit-like search" is clear and implementable in Postgres:

1. Lexical candidate retrieval with an inverted index (BM25/`ts_rank`).
2. A re-rank that blends relevance with age, score and comment count.
3. Field operators + boolean syntax parsed before the lexical stage.
4. A permissive second pass when the strict query returns nothing.
5. Separately searchable documents (posts, comments, communities), and typo tolerance for
   community names.

## 2. Engine options

| Option | Ranking | Typo tolerance | Ops cost here | Fit |
| --- | --- | --- | --- | --- |
| **Postgres `tsvector` + `ts_rank_cd`** | No corpus statistics; ranks each document alone; no top-K pushdown | Needs `pg_trgm` on top | Zero new services | Baseline, always available |
| **`lakebase_text` (Lakebase Search, Neon)** | True BM25 (TF, doc length, corpus IDF) with Block-Max WAND top-K | No; pairs with `pg_trgm` | Zero new services, `CREATE EXTENSION` | **Best available on Neon** |
| ParadeDB `pg_search` | BM25 + facets, ICU/Lindera tokenizers | Yes (fuzzy) | Extra infra | **Retired on Neon 2026-09-21** |
| `pg_textsearch` (Tiger Data) | BM25, `<@>` operator | No | Tiger Cloud only | Not available on Neon |
| Meilisearch / Typesense | BM25 + typo tolerance, facets, instant search | Yes | Second datastore + sync pipeline | Good UX, but a second source of truth |
| Elasticsearch / OpenSearch | BM25 + LTR + vectors | Yes | Cluster + sync | What Reddit uses; far too heavy here |

Evidence for the Neon column:
[Neon FAQ — pg_search vs pg_textsearch vs Lakebase Search](https://neon.com/faqs/pg-search-vs-pg_textsearch-vs-lakebase-search-bm25),
[Neon extension list](https://neon.com/docs/extensions/pg-extensions) (`pg_search` is listed as
"Unavailable"), [pg_search deprecation notice](https://neon.com/docs/extensions/pg_search),
[`pg_textsearch` README](https://github.com/timescale/pg_textsearch).

## 3. Decision

**Use Postgres as the search engine, on Neon, with `lakebase_text` BM25 when the project's Neon
database exposes it and `ts_rank_cd` when it does not.**

Rationale:

- The data already lives in Postgres. A second datastore buys typo tolerance and facets at the
  cost of a sync pipeline, a second set of credentials and a new failure mode — not worth it for a
  learning app with a few thousand rows.
- `lakebase_text` gives real BM25 (term rarity is what Reddit calls "relative rarity of each
  word") on the same `tsvector` column, so the upgrade path is one index, not a rewrite.
- Postgres FTS is weak exactly where Reddit is weak too: no semantic matching, no synonyms. The
  mitigations are the same as Reddit's older stack — OR-recall fallback, trigram suggestions,
  engagement/recency re-rank.
- If the app ever outgrows this, the search **document** table defined in
  `docs/SEARCH_ARCHITECTURE.md` is already the right shape to feed Meilisearch/Typesense.

Because a BM25 index may not exist on the database we are handed, the API selects its ranking
expression at query time (`SEARCH_RANKER=bm25|native`), and both paths return the identical
contract.

## 4. What we deliberately do not do

- No embeddings / vector search in v1. It changes the product (semantic "similar posts"), needs an
  embedding pipeline and an LLM/embedding vendor, and Reddit itself only added it as an LTR
  feature.
- No click-logging or learned weights in v1. The re-rank weights are constants, documented and
  tunable in one SQL file; a click table is the natural phase 2 and can slot into the same
  candidate CTE.
- No federated/deep pagination beyond the candidate cap (Reddit's own listings cap out too).
