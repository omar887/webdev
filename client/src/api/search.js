import api from './axios'

// Both calls go through the shared axios instance so the 401 -> refresh interceptor
// in client/src/api/axios.js keeps working. Vite proxies /api to the Express server.
export async function searchPosts(params, signal) {
  const query = { ...params }
  if (!query.mode) delete query.mode
  const { data } = await api.get('/api/search', { params: query, signal })
  return data
}

export async function suggest(term, signal) {
  const { data } = await api.get('/api/search/suggest', {
    params: { q: term, limit: 6 },
    signal,
  })
  return data.results ?? []
}
