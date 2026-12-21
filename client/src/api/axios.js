import axios from 'axios'
let base = "http://localhost:3000/"
if (import.meta.env.VITE_API_URL) {
    base = import.meta.env.VITE_API_URL
}
const api = axios.create({ baseURL: base, withCredentials: true })

// Passes successful responses through untouched.
function okay(success) {
    return success
}

// Refreshes an expired access token once via /auth/refresh and retries the request.
async function notokay(failure) {
    if (failure.response?.data?.error === "expired" && !failure.config._retry) {
        failure.config._retry = true
        try {
            await api.post('/auth/refresh')
            return api(failure.config)
        } catch (errrefresh) {
            return Promise.reject(errrefresh)
        }
    }
    return Promise.reject(failure)
}

api.interceptors.response.use(okay, notokay)

// Maps one /search result row into the post shape <Post /> expects.
function fromSearch(r) {
    return {
        id: r.id,
        title: r.title,
        body: r.snippet ? r.snippet.replace(/<\/?mark>/g, "") : "",
        username: r.author?.username || "deleted",
        community_name: r.community?.name || "",
        community_id: r.community?.id ?? null,
        votes: r.score ?? 0,
        comments_number: r.comment_count ?? 0,
        created_at: r.created_at,
    }
}

// Loads one feed page. Tries the backend's Redis-backed GET /posts (leaderboard + post cache) first,
// and falls back to public GET /search when logged out (401), the route is missing (404), or Redis is down.
// `token` is the opaque next-page token returned as `nextCursor` by the previous call.
export async function getFeed(sort = "hot", token = undefined, limit = 25) {
    if (sort !== "new" && token?.source !== "search") {
        try {
            const res = await api.get("/posts", {
                params: { sort, offset: token?.offset ?? 0, limit },
                timeout: 4000,
            })
            return {
                posts: res.data.posts || [],
                hasMore: Boolean(res.data.hasMore),
                nextCursor: res.data.hasMore ? { source: "redis", offset: res.data.nextOffset } : null,
            }
        } catch (err) {
            if (token?.source === "redis") throw err
        }
    }

    const mappedSort = sort === "top" ? "top" : sort === "new" ? "new" : "hot"
    const cursor = token?.source === "search" ? token.cursor : undefined
    const res = await api.get("/search", {
        params: { type: "posts", sort: mappedSort, nsfw: "false", limit, ...(cursor ? { cursor } : {}) },
    })
    const next = res.data.next_cursor || null
    return {
        posts: (res.data.results || []).map(fromSearch),
        hasMore: Boolean(next),
        nextCursor: next ? { source: "search", cursor: next } : null,
    }
}

export default api
