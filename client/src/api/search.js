import api from './axios'

// Goes through origin/main's shared axios instance (baseURL: http://localhost:3000/).
// Mounted at /search and /search/suggest to match origin/main's no-/api prefix convention.
// Calls GET /search defaulting to hybrid mode (auto-falls back to lexical when needed).
export async function searchPosts(params, signal) {
  const query = { ...params, mode: params.mode || 'hybrid' }
  const { data } = await api.get('/search', { params: query, signal })
  return data
}

// Calls GET /search/suggest for up to 6 autocomplete entries.
export async function suggest(term, signal) {
  const { data } = await api.get('/search/suggest', {
    params: { q: term, limit: 6 },
    signal,
  })
  return data.results ?? []
}
