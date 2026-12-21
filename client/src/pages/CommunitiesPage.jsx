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

  // Calls the real authenticated /communities endpoints (no /search fallback when logged out).
  useEffect(() => {
    let cancelled = false;

    api
      .get("/communities")
      .then(async (res) => {
        if (cancelled) return;
        const list = res.data.communities || [];
        setError("");
        setCommunities(list);

        if (name) {
          const match = list.find((c) => String(c.name).toLowerCase() === String(name).toLowerCase());
          if (!match) {
            setPosts([]);
            setError(`Community r/${name} not found.`);
            return;
          }
          const postsRes = await api.get(`/communities/${match.id}/posts`);
          if (!cancelled) setPosts(postsRes.data.posts || []);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setCommunities([]);
        setPosts([]);
        setError(
          err.response?.status === 401
            ? name ? `Log in to view r/${name}.` : "Log in to see communities."
            : "Could not load communities."
        );
      })
      .finally(() => {
        if (!cancelled) setLoadedKey(viewKey);
      });

    return () => {
      cancelled = true;
    };
  }, [name, viewKey]);

  // Creates a new community via POST /communities.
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
