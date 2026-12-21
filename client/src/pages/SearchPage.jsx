import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { searchPosts } from '../api/search'
import api, { fromSearch } from '../api/axios'
import Post from '../Posts'
import Avatar from '../components/Avatar'
import './SearchPage.css'

const TYPES = [
  { value: 'posts', label: 'Posts' },
  { value: 'communities', label: 'Communities' },
  { value: 'users', label: 'Users' },
  { value: 'comments', label: 'Comments' },
  { value: 'all', label: 'All' },
]

const TIMEFRAMES = [
  { value: 'all', label: 'All time' },
  { value: 'hour', label: 'Past hour' },
  { value: 'day', label: 'Past day' },
  { value: 'week', label: 'Past week' },
  { value: 'month', label: 'Past month' },
  { value: 'year', label: 'Past year' },
]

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

function CommunityResult({ name, members, snippet, myIds }) {
  const [community, setCommunity] = useState(null)
  const [toggled, setToggled] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.get(`/communities/${name}`).then((res) => setCommunity(res.data.community))
  }, [name])

  async function toggleJoin() {
    try {
      if (joined) {
        await api.delete(`/communities/${community.id}/members/me`)
      } else {
        await api.post(`/communities/${community.id}/members`)
      }
      setToggled(!joined)
    } catch {
      setError('Log in to join.')
    }
  }

  let image = null
  let joined = false
  if (community) {
    image = community.image
    joined = myIds.includes(community.id)
  }
  if (toggled !== null) joined = toggled

  return (
    <div className="comm-card comm-card-row search-comm">
      <Avatar src={image} name={name} size={48} />
      <div className="search-comm-info">
        <Link to={`/r/${name}`}><strong>r/{name}</strong></Link>
        <span>{members} members</span>
        <p dangerouslySetInnerHTML={{ __html: snippet }} />
        {error && <span>{error}</span>}
      </div>
      {community && (
        <button type="button" className="nav-login-btn" onClick={toggleJoin}>
          {joined ? 'Leave' : 'Join'}
        </button>
      )}
    </div>
  )
}

export default function SearchPage() {
  const [params, setParams] = useSearchParams()

  const q = params.get('q') ?? ''
  const type = params.get('type') ?? 'posts'
  const frame = params.get('t') ?? 'all'
  const community = params.get('community') ?? ''

  const writeParams = (key, value, defaultValue) => {
    const next = new URLSearchParams(params)
    if (!value || value === defaultValue) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  const search = useInfiniteQuery({
    queryKey: ['search', q, type, frame, community],
    queryFn: ({ pageParam, signal }) =>
      searchPosts(
        {
          q,
          type,
          t: frame,
          mode: 'hybrid',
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

  const [myIds, setMyIds] = useState([])

  useEffect(() => {
    api.get('/users/me/communities')
      .then((res) => setMyIds(res.data.communities.map((c) => c.id)))
      .catch(() => setMyIds([]))
  }, [])

  return (
    <main className="search-page">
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
        </div>
      </div>

      {!q.trim() && <p className="search-hint">Type a query. Operators work too: subreddit:cats, author:ana, title:&quot;door latch&quot;.</p>}

      {search.isPending && q.trim() && <p className="search-hint">Searching…</p>}

      {search.isError && <p className="search-error">{search.error.message}</p>}

      {search.isSuccess && results.length === 0 && (
        <p className="search-hint">No results for “{q}”. Try fewer words.</p>
      )}

      <div className="feed">
        {results.map((item) => {
          if (item.type === 'post') {
            return <Post key={`post:${item.id}`} {...fromSearch(item)} />
          }
          if (item.type === 'community') {
            return (
              <CommunityResult
                key={`community:${item.id}`}
                name={item.community.name}
                members={item.score}
                snippet={item.snippet}
                myIds={myIds}
              />
            )
          }
          return (
          <div key={`${item.type}:${item.id}`} className={`result result-${item.type}`}>
            <div className="result-meta">
              <span className="pill">{item.type}</span>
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
              <span>{item.score} {item.type === 'community' ? 'members' : item.type === 'user' ? 'souls' : 'points'}</span>
              {item.type === 'post' && <span>{item.comment_count} comments</span>}
            </div>
          </div>
          )
        })}
      </div>

      {search.hasNextPage && (
        <button
          type="button"
          className="feed-more"
          onClick={() => search.fetchNextPage()}
          disabled={search.isFetchingNextPage}
        >
          {search.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </button>
      )}
    </main>
  )
}
