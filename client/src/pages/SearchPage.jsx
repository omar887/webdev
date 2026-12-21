import { useEffect, useState } from 'react'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import SearchBar from '../components/SearchBar'
import { searchPosts } from '../api/search'
import './SearchPage.css'

const TYPES = [
  { value: 'posts', label: 'Posts' },
  { value: 'communities', label: 'Communities' },
  { value: 'users', label: 'Users' },
  { value: 'comments', label: 'Comments' },
  { value: 'all', label: 'All' },
]

const SORTS = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'hot', label: 'Hot' },
  { value: 'top', label: 'Top' },
  { value: 'new', label: 'New' },
  { value: 'comments', label: 'Comments' },
]

const TIMEFRAMES = [
  { value: 'all', label: 'All time' },
  { value: 'hour', label: 'Past hour' },
  { value: 'day', label: 'Past day' },
  { value: 'week', label: 'Past week' },
  { value: 'month', label: 'Past month' },
  { value: 'year', label: 'Past year' },
]

const MODES = [
  { value: 'lexical', label: 'Lexical' },
  { value: 'hybrid', label: 'Hybrid' },
]

// Formats an ISO timestamp into a compact relative age label (e.g. "3h ago").
function timeAgo(iso) {
  const seconds = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  const units = [
    ['y', 31_536_000],
    ['mo', 2_592_000],
    ['d', 86_400],
    ['h', 3600],
    ['m', 60],
  ]
  for (const [label, size] of units) {
    if (seconds >= size) return `${Math.floor(seconds / size)}${label} ago`
  }
  return `${seconds}s ago`
}

// URL-driven search page supporting types, sorts, timeframes, lexical/hybrid mode, and infinite paging.
export default function SearchPage() {
  const [params, setParams] = useSearchParams()

  const q = params.get('q') ?? ''
  const type = params.get('type') ?? 'posts'
  const sort = params.get('sort') ?? 'relevance'
  const frame = params.get('t') ?? 'all'
  const mode = params.get('mode') ?? 'lexical'
  const community = params.get('community') ?? ''

  const [term, setTerm] = useState(q)
  const [prevQ, setPrevQ] = useState(q)
  if (q !== prevQ) {
    setPrevQ(q)
    setTerm(q)
  }

  const writeParams = (key, value, defaultValue) => {
    const next = new URLSearchParams(params)
    if (!value || value === defaultValue) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  // Typing updates the URL after a pause, so the query key (and the request) changes once.
  useEffect(() => {
    const id = setTimeout(() => {
      if (term.trim() === q) return
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        if (term.trim()) next.set('q', term.trim())
        else next.delete('q')
        return next
      }, { replace: true })
    }, 300)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term])

  const search = useInfiniteQuery({
    queryKey: ['search', q, type, sort, frame, mode, community],
    queryFn: ({ pageParam, signal }) =>
      searchPosts(
        {
          q,
          type,
          sort,
          t: frame,
          mode,
          community: community || undefined,
          cursor: pageParam,
          limit: 25,
        },
        signal,
      ),
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: q.trim().length > 0,
    placeholderData: keepPreviousData,
  })

  const results = search.data?.pages.flatMap((page) => page.results) ?? []
  const meta = search.data?.pages[0]

  return (
    <main className="search-page">
      <header className="search-header">
        <Link to="/" className="brand">
          webdev
        </Link>
        <SearchBar
          value={term}
          onChange={setTerm}
          onSubmit={(value) => writeParams('q', value.trim(), '')}
        />
      </header>

      <div className="search-controls">
        <nav className="control-group" aria-label="Content type">
          {TYPES.map((item) => (
            <button
              key={item.value}
              type="button"
              className={type === item.value ? 'active' : ''}
              onClick={() => writeParams('type', item.value, 'posts')}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="control-row">
          <label title={mode === 'hybrid' ? 'Hybrid mode ranks by combined relevance (RRF)' : undefined}>
            Sort
            <select
              value={mode === 'hybrid' ? 'relevance' : sort}
              disabled={mode === 'hybrid'}
              onChange={(event) => writeParams('sort', event.target.value, 'relevance')}
            >
              {mode === 'hybrid' ? (
                <option value="relevance">Relevance (RRF)</option>
              ) : (
                SORTS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))
              )}
            </select>
          </label>

          <label>
            Time
            <select value={frame} onChange={(event) => writeParams('t', event.target.value, 'all')}>
              {TIMEFRAMES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Mode
            <select value={mode} onChange={(event) => writeParams('mode', event.target.value, 'lexical')}>
              {MODES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          {meta && (
            <p className="search-meta">
              {results.length} shown · {meta.took_ms} ms · ranker {meta.ranker}
              {meta.fallback ? ` · fallback (${meta.fallback_reason || 'lexical'})` : ''}
              {meta.relaxed ? ' · relaxed match' : ''}
            </p>
          )}
        </div>
      </div>

      {!q.trim() && <p className="search-hint">Type a query. Operators work too: subreddit:cats, author:ana, title:&quot;door latch&quot;.</p>}

      {search.isPending && q.trim() && <p className="search-hint">Searching…</p>}

      {search.isError && <p className="search-error">{search.error.message}</p>}

      {search.isSuccess && results.length === 0 && (
        <p className="search-hint">No results for “{q}”. Try fewer words or another sort.</p>
      )}

      <ol className="search-results">
        {results.map((item) => (
          <li key={`${item.type}:${item.id}`} className={`result result-${item.type}`}>
            <div className="result-meta">
              <span className="pill">{item.type}</span>
              {item.match_type && <span className="pill">{item.match_type}</span>}
              {item.community && (
                <Link to={`/r/${item.community.name}`} className="community">
                  r/{item.community.name}
                </Link>
              )}
              {item.author && <span className="author">u/{item.author.username}</span>}
              <span className="time">{timeAgo(item.created_at)}</span>
            </div>

            <h2>
              <Link to={item.permalink || '#'}>
                {item.type === 'user' ? `u/${item.title}` : item.type === 'community' ? `r/${item.title}` : (item.title ?? 'Comment')}
              </Link>
            </h2>

            {/* snippet is escaped server-side; only <mark> markers survive (see formatSnippet). */}
            {item.type !== 'user' && (
              <p className="snippet" dangerouslySetInnerHTML={{ __html: item.snippet }} />
            )}

            <div className="result-stats">
              <span>{item.score} {item.type === 'community' ? 'members' : item.type === 'user' ? 'karma' : 'points'}</span>
              {item.type === 'post' && <span>{item.comment_count} comments</span>}
            </div>
          </li>
        ))}
      </ol>

      {search.hasNextPage && (
        <button
          type="button"
          className="load-more"
          onClick={() => search.fetchNextPage()}
          disabled={search.isFetchingNextPage}
        >
          {search.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </button>
      )}
    </main>
  )
}
