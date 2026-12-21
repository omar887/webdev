import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api, { getCommunityFeed, getNewCommunityFeed } from "../api/axios";
import Post from "../Posts";

const PAGE = 25;

// Communities directory (/communities) and single community view (/r/:name).
export default function CommunitiesPage() {
  const { name } = useParams();
  const [sort, setSort] = useState("hot");
  const [communities, setCommunities] = useState([]);
  const [posts, setPosts] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadedKey, setLoadedKey] = useState(null);
  const viewKey = name ? `${name}:${sort}` : "__all__";
  const loading = loadedKey !== viewKey;
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", title: "", description: "" });
  const [showCreate, setShowCreate] = useState(false);
  const [community, setCommunity] = useState(null);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    if (!name) return;
    api
      .get(`/communities/${name}`)
      .then((res) => {
        setCommunity(res.data.community);
        return api
          .get("/users/me/communities")
          .then((mine) => setJoined(mine.data.communities.some((c) => c.id === res.data.community.id)));
      })
      .catch(() => setJoined(false));
  }, [name]);

  async function toggleJoin() {
    try {
      if (joined) await api.delete(`/communities/${community.id}/members/me`);
      else await api.post(`/communities/${community.id}/members`);
      const res = await api.get(`/communities/${community.id}`);
      setCommunity(res.data.community);
      setJoined(!joined);
    } catch {
      setError("Could not update membership.");
    }
  }

  function switchSort(next) {
    if (next === sort) return;
    setSort(next);
    setError("");
    setPosts([]);
    setNextCursor(null);
  }

  // Loads either a single community's public posts or the full communities list.
  useEffect(() => {
    let cancelled = false;

    if (name) {
      const request =
        sort === "new"
          ? getNewCommunityFeed(name, undefined, PAGE)
          : getCommunityFeed(name, "hot", undefined, PAGE);

      request
        .then((data) => {
          if (cancelled) return;
          setError("");
          setPosts(data.posts);
          setNextCursor(data.nextCursor);
        })
        .catch(() => {
          if (!cancelled) {
            setPosts([]);
            setNextCursor(null);
            setError(`Could not load posts for r/${name}.`);
          }
        })
        .finally(() => {
          if (!cancelled) setLoadedKey(viewKey);
        });
    } else {
      api
        .get("/communities")
        .then((res) => {
          if (cancelled) return;
          setError("");
          setCommunities(res.data.communities || []);
        })
        .catch(() =>
          api
            .get("/search", { params: { type: "communities", nsfw: "false", sort: "top", limit: 50 } })
            .then((res) => {
              if (cancelled) return;
              setError("");
              setCommunities(
                (res.data.results || []).map((r) => ({
                  id: r.id,
                  name: r.title,
                  title: r.title,
                  description: r.snippet ? r.snippet.replace(/<\/?mark>/g, "") : "",
                  member_count: r.score ?? 0,
                }))
              );
            })
            .catch(() => {
              if (!cancelled) setError("Could not load communities.");
            })
        )
        .finally(() => {
          if (!cancelled) setLoadedKey(viewKey);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [name, sort, viewKey]);

  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    setError("");
    try {
      const data =
        sort === "new"
          ? await getNewCommunityFeed(name, nextCursor, PAGE)
          : await getCommunityFeed(name, "hot", nextCursor, PAGE);
      setPosts((prev) => prev.concat(data.posts));
      setNextCursor(data.nextCursor);
    } catch {
      setError("Could not load more posts.");
    }
    setLoadingMore(false);
  }

  // Creates a new public community via POST /communities.
  async function handleCreate(e) {
    e.preventDefault();
    setError("");
    try {
      const res = await api.post("/communities", { ...form, visibility: "public" });
      setCommunities((prev) => [res.data.community, ...prev]);
      setForm({ name: "", title: "", description: "" });
      setShowCreate(false);
    } catch (err) {
      setError(err.response?.status === 401 ? "Log in to create a community." : "Could not create community.");
    }
  }

  if (name) {
    return (
      <div className="feed">
        <div className="comm-header">
          <div>
            <h1>{community?.title || `r/${name}`}</h1>
            <p>r/{name} · {community?.member_count ?? 0} members</p>
            {community?.description && <p>{community.description}</p>}
            <Link to="/communities" className="comm-back">← All communities</Link>
          </div>
          {community && (
            <button type="button" className="nav-login-btn" onClick={toggleJoin}>
              {joined ? "Leave" : "Join"}
            </button>
          )}
        </div>
        <div className="feed-tabs">
          <button type="button" className={sort === "hot" ? "active" : ""} onClick={() => switchSort("hot")}>Hot</button>
          <button type="button" className={sort === "new" ? "active" : ""} onClick={() => switchSort("new")}>New</button>
        </div>
        {loading && <p className="feed-msg">Loading...</p>}
        {error && <p className="feed-msg">{error}</p>}
        {!loading && !error && posts.length === 0 && <p className="feed-msg">No posts in r/{name} yet.</p>}
        {posts.map((p) => (
          <Post key={p.id} {...p} />
        ))}
        {!loading && nextCursor && (
          <button type="button" className="feed-more" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? "Loading..." : "Load more"}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="feed">
      <div className="comm-header">
        <h1>Communities</h1>
        <button type="button" className="nav-login-btn" onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? "Cancel" : "Create"}
        </button>
      </div>

      {showCreate && (
        <form className="comm-create-form" onSubmit={handleCreate}>
          <input
            required
            placeholder="name (no spaces)"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
          <input
            required
            placeholder="Title"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
          />
          <input
            placeholder="Description"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
          <button type="submit" className="feed-more">Create community</button>
        </form>
      )}

      {loading && <p className="feed-msg">Loading...</p>}
      {error && <p className="feed-msg">{error}</p>}

      <div className="comm-list">
        {communities.map((c) => (
          <Link key={c.id} to={`/r/${c.name}`} className="comm-card">
            <strong>r/{c.name}</strong>
            {c.description && <p>{c.description}</p>}
            <span>{c.member_count ?? 0} members</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
