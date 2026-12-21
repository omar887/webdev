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
let refreshPromise = null

async function notokay(failure) {
    const url = failure.config?.url || ""
    const isAuthRoute = url.startsWith("/auth/") && url !== "/auth/me"
    if (failure.response?.data?.error === "expired" && !failure.config._retry && !isAuthRoute) {
        failure.config._retry = true
        try {
            if (!refreshPromise) {
                refreshPromise = api.post('/auth/refresh').finally(() => {
                    refreshPromise = null
                })
            }
            await refreshPromise
            return api(failure.config)
        } catch (errrefresh) {
            if (errrefresh.response?.data?.error === "used") {
                return api(failure.config)
            }
            if (failure.config.method === "get" && url !== "/auth/me") {
                return api(failure.config)
            }
            return Promise.reject(errrefresh)
        }
    }
    return Promise.reject(failure)
}

api.interceptors.response.use(okay, notokay)

// Maps one /search result row into the post shape <Post /> expects.
export function fromSearch(r) {
    return {
        id: r.id,
        title: r.title,
        body: r.snippet ? r.snippet.replace(/<\/?mark>/g, "") : "",
        username: r.author?.username || "deleted",
        community_name: r.community?.name || "",
        community_id: r.community?.id ?? null,
        votes: r.score ?? 0,
        comments_number: r.comment_count ?? 0,
        media: r.url,
        created_at: r.created_at,
    }
}

export async function searchFeed(sort, token, limit, community, t) {
    const mappedSort = sort === "top" ? "top" : sort === "new" ? "new" : "hot"
    const cursor = token?.source === "search" ? token.cursor : undefined
    const res = await api.get("/search", {
        params: {
            type: "posts",
            ...(community ? { community } : {}),
            sort: mappedSort,
            nsfw: "false",
            t,
            limit,
            ...(cursor ? { cursor } : {}),
        },
    })
    const next = res.data.next_cursor || null
    return {
        posts: (res.data.results || []).map(fromSearch),
        hasMore: Boolean(next),
        nextCursor: next ? { source: "search", cursor: next } : null,
    }
}

function fromRecommended(p) {
    return {
        id: p.id,
        title: p.title,
        body: p.body || "",
        username: p.username || "deleted",
        user_pfp: p.user_pfp,
        community_name: p.community_name || "",
        votes: p.votes ?? p.score ?? 0,
        comments_number: p.comments_number ?? p.comment_count ?? 0,
        media: p.media || p.url || undefined,
        created_at: p.created_at,
    }
}

// Loads one feed page. Tries the backend's Redis-backed GET /posts (leaderboard + post cache) first,
// and falls back to public GET /search when logged out (401), the route is missing (404), or Redis is down.
// `token` is the opaque next-page token returned as `nextCursor` by the previous call.
export async function getFeed(sort = "hot", token = undefined, limit = 25) {
    if (sort === "new") {
        return searchFeed(sort, token, limit)
    }

    if (token?.source !== "search") {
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

    return searchFeed(sort, token, limit)
}

export async function getCommunityFeed(community, sort = "hot", token = undefined, limit = 25) {
    if (sort === "new") {
        return getNewCommunityFeed(community, token, limit)
    }

    if (token?.source !== "search") {
        try {
            const res = await api.get(`/communities/${community}/posts`, {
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

    return searchFeed(sort, token, limit, community)
}

export async function getNewCommunityFeed(community, token = undefined, limit = 25) {
    return searchFeed("new", token, limit, community)
}

export async function getRecommendedFeed() {
    const res = await api.get("/foryou")
    return {
        posts: (res.data || []).map(fromRecommended),
        hasMore: false,
        nextCursor: null,
    }
}

export default api
