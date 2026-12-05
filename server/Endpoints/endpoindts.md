# Endpoint contract

Implemented by `server/app.js` (mounts every router at `/api`) and
`server/Endpoints/search_endpoints.js`. Errors always use the repository's shape:
`{ "error": "<message>" }`.

Resource endpoints for posts/comments/communities/users live on their own branches and are
mounted at `/api` when they land. Their shape is fixed by `posts_endpoints.js` on `origin/posts`
(`comm_id`, `user_id`, `title`, `image_url`) and by `comments.js` on `origin/comments`
(`{ id, username, body, created_at, upvotes }`).

## GET /api/search

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `q` | string | required\* | Free text plus field operators. Max 256 chars. |
| `type` | `posts` \| `comments` \| `communities` \| `all` | `posts` | Invalid values → 400. |
| `sort` | `relevance` \| `hot` \| `top` \| `new` \| `comments` | `relevance` | Invalid values → 400. |
| `t` | `hour` \| `day` \| `week` \| `month` \| `year` \| `all` | `all` | Window on `created_at`. |
| `community` | string | – | Hard filter, case-insensitive. |
| `author` | string | – | Hard filter, case-insensitive. |
| `nsfw` | `true` \| `false` | – | Filter on the community's NSFW flag. |
| `limit` | integer 1–50 | `25` | |
| `cursor` | string | – | `next_cursor` from the previous page. |

\* `q` may be empty when `community` or `author` is supplied (browsing a community through
search). A query with neither is a 400.

### Field operators inside `q`

`subreddit:` / `community:`, `author:` / `user:`, `flair:`, `site:` / `domain:`, `self:` (true/false),
`title:`, `selftext:`, `url:`. Values containing spaces must be quoted: `title:"door latch"`.
Quoted phrases, `OR` and `NOT` are supported and **upper-case**, matching Reddit. Unknown
`word:value` pairs are treated as plain search text.

### 200 response

```json
{
  "query": {
    "raw": "kitten subreddit:cats",
    "text": "kitten",
    "filters": { "community": "cats" },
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
      "id": "018f2c1a-...",
      "type": "post",
      "title": "My kitten learned to open doors",
      "snippet": "…<mark>kitten</mark> learned to open doors…",
      "community": { "id": 3, "name": "cats" },
      "author": { "id": 42, "username": "ana" },
      "url": null,
      "flair": "video",
      "score": 132,
      "comment_count": 18,
      "hot_score": 4512.7,
      "created_at": "2026-11-30T10:11:12.000Z",
      "rank": 0.8723,
      "permalink": "/posts/018f2c1a-..."
    }
  ],
  "next_cursor": "eyJrIjo..."
}
```

- `relaxed: true` means the strict AND query matched nothing and the OR fallback was used.
- `snippet` may contain `<mark>` and is **escaped** for everything else; render it as HTML.
- `next_cursor` is `null` on the last page. Keyset only — there is no `offset`.
- `results` mixes types only when `type=all`; each item carries `type`.

### Errors

| Status | When |
| --- | --- |
| 400 | unknown `type`/`sort`/`t`, `limit` out of range, invalid `cursor`, missing query |
| 503 | `DATABASE_URL` is not configured |
| 500 | unexpected database/server failure (details logged, never returned) |

## GET /api/search/suggest

| Param | Type | Default |
| --- | --- | --- |
| `q` | string (2+ chars useful) | required |
| `limit` | integer 1–10 | `6` |

```json
{
  "query": "cat",
  "results": [
    { "label": "cats", "kind": "community" },
    { "label": "Cat advice needed", "kind": "post" }
  ]
}
```

Backed by pg_trgm `similarity` + prefix match, cached in-process for 30 s.
