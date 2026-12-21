import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { suggest } from '../api/search'

// Controlled search box with 250 ms debounced autocomplete across communities, users, and posts.
export default function SearchBar({ value, onChange, onSubmit }) {
  const [open, setOpen] = useState(false)
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), 250)
    return () => clearTimeout(id)
  }, [value])

  const { data: suggestions = [] } = useQuery({
    queryKey: ['search-suggest', debounced],
    queryFn: ({ signal }) => suggest(debounced, signal),
    enabled: open && debounced.trim().length >= 2,
    staleTime: 30_000,
  })

  function submit(term) {
    setOpen(false)
    onSubmit(String(term ?? value).trim())
  }

  return (
    <div className="searchbar">
      <form
        className="searchbar-form"
        role="search"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <input
          type="search"
          name="q"
          value={value}
          placeholder="Search posts, communities, users and comments"
          autoComplete="off"
          aria-label="Search"
          onChange={(event) => {
            onChange(event.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
        />
        <button type="submit">Search</button>
      </form>

      {open && suggestions.length > 0 && (
        <ul className="searchbar-suggestions">
          {suggestions.map((item) => (
            <li key={`${item.kind}:${item.label}`}>
              <button type="button" onMouseDown={() => submit(item.label)}>
                <span className="kind">
                  {item.kind === 'community' ? 'r/' : item.kind === 'user' ? 'u/' : ''}
                </span>
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
