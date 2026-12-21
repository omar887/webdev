import api from './axios'

// Goes through origin/main's shared axios instance (baseURL: http://localhost:3000/).
// Mounted at /search and /search/suggest to match origin/main's no-/api prefix convention.
// Calls GET /search with optional mode (lexical | hybrid) and abort signal.
export async function searchPosts(params, signal) {
  const query = { ...params }
  if (!query.mode) delete query.mode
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
