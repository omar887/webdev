import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api from "../api/axios";
import Post from "../Posts";

// Communities directory (/communities) and single community view (/r/:name).
export default function CommunitiesPage() {
  const { name } = useParams();
  const [communities, setCommunities] = useState([]);
  const [posts, setPosts] = useState([]);
  const [loadedKey, setLoadedKey] = useState(null);
  const viewKey = name || "__all__";
  const loading = loadedKey !== viewKey;
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", title: "", description: "" });
  const [showCreate, setShowCreate] = useState(false);

  // Loads either a single community's public posts or the full communities list.
  useEffect(() => {
    let cancelled = false;

    if (name) {
      api
        .get("/search", { params: { type: "posts", community: name, sort: "hot", limit: 25 } })
        .then((res) => {
          if (cancelled) return;
          setError("");
          setPosts(
            (res.data.results || []).map((r) => ({
              id: r.id,
              title: r.title,
              body: r.snippet ? r.snippet.replace(/<\/?mark>/g, "") : "",
              username: r.author?.username || "deleted",
              votes: r.score ?? 0,
              comments_number: r.comment_count ?? 0,
              created_at: r.created_at,
            }))
          );
        })
        .catch(() => {
          if (!cancelled) setError(`Could not load posts for r/${name}.`);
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
  }, [name, viewKey]);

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
            <h1>r/{name}</h1>
            <Link to="/communities" className="comm-back">← All communities</Link>
          </div>
        </div>
        {loading && <p className="feed-msg">Loading...</p>}
        {error && <p className="feed-msg">{error}</p>}
        {!loading && !error && posts.length === 0 && <p className="feed-msg">No posts in r/{name} yet.</p>}
        {posts.map((p) => (
          <Post key={p.id} {...p} />
        ))}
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
          <Link key={c.id} to={`/r/${encodeURIComponent(c.name)}`} className="comm-card">
            <strong>r/{c.name}</strong>
            {c.description && <p>{c.description}</p>}
            <span>{c.member_count ?? 0} members</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
