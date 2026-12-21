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

// Loads public posts for the Popular feed via /search (no backend edit required).
export function getFeed(sort = "hot", cursor = undefined, limit = 25) {
    const mappedSort = sort === "top" ? "top" : sort === "new" ? "new" : "hot"
    return api
        .get("/search", { params: { type: "posts", sort: mappedSort, nsfw: "false", limit, ...(cursor ? { cursor } : {}) } })
        .then((res) => ({
            posts: (res.data.results || []).map((r) => ({
                id: r.id,
                title: r.title,
                body: r.snippet ? r.snippet.replace(/<\/?mark>/g, "") : "",
                username: r.author?.username || "deleted",
                community_name: r.community?.name || "",
                community_id: r.community?.id ?? null,
                votes: r.score ?? 0,
                comments_number: r.comment_count ?? 0,
                created_at: r.created_at,
            })),
            hasMore: Boolean(res.data.next_cursor),
            nextCursor: res.data.next_cursor || null,
        }))
}

export default api
