import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api, { getCommunityFeed, getNewCommunityFeed } from "../api/axios";
import Post from "../Posts";
import Avatar from "../components/Avatar";
import readImage from "../api/readImage";

const PAGE = 25;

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
  const [form, setForm] = useState({ name: "", title: "", description: "", image: "", banner_url: "" });
  const [showCreate, setShowCreate] = useState(false);
  const [community, setCommunity] = useState(null);
  const [joined, setJoined] = useState(false);
  const [me, setMe] = useState(null);
  const [editingCommunity, setEditingCommunity] = useState(false);
  const [communityForm, setCommunityForm] = useState({ title: "", description: "", image: "", banner_url: "" });
  const navigate = useNavigate();

  useEffect(() => {
    if (!name) return;

    async function loadCommunity() {
      const [commRes, meRes, mineRes] = await Promise.all([
        api.get(`/communities/${name}`),
        api.get("/auth/me").catch(() => null),
        api.get("/users/me/communities").catch(() => null),
      ]);
      setCommunity(commRes.data.community);
      setMe(meRes ? meRes.data.user : null);

      const myList = mineRes ? mineRes.data.communities : [];
      const isMember = myList.some((c) => c.id === commRes.data.community.id);
      setJoined(isMember);
    }

    loadCommunity().catch(() => setJoined(false));
  }, [name]);

  async function toggleJoin() {
    try {
      if (joined) {
        await api.delete(`/communities/${community.id}/members/me`);
      } else {
        await api.post(`/communities/${community.id}/members`);
      }
      const res = await api.get(`/communities/${community.id}`);
      setCommunity(res.data.community);
      setJoined(!joined);
    } catch {
      setError("Could not update membership.");
    }
  }

  function startEditCommunity() {
    setCommunityForm({
      title: community.title,
      description: community.description || "",
      image: community.image || "",
      banner_url: community.banner_url || "",
    });
    setEditingCommunity(true);
  }

  async function pickCommunityImage(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError("");
    try {
      const image = await readImage(file, 256);
      setCommunityForm((f) => ({ ...f, image }));
    } catch (err) {
      setError(err.message || "Could not read image.");
    }
  }

  async function pickCommunityBanner(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError("");
    try {
      const banner_url = await readImage(file, 1200);
      setCommunityForm((f) => ({ ...f, banner_url }));
    } catch (err) {
      setError(err.message || "Could not read image.");
    }
  }

  async function pickNewCommunityImage(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError("");
    try {
      const image = await readImage(file, 256);
      setForm((f) => ({ ...f, image }));
    } catch (err) {
      setError(err.message || "Could not read image.");
    }
  }

  async function pickNewCommunityBanner(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError("");
    try {
      const banner_url = await readImage(file, 1200);
      setForm((f) => ({ ...f, banner_url }));
    } catch (err) {
      setError(err.message || "Could not read image.");
    }
  }

  async function saveCommunity(e) {
    e.preventDefault();
    try {
      const res = await api.patch(`/communities/${community.id}`, {
        title: communityForm.title,
        description: communityForm.description,
        image: communityForm.image || null,
        banner_url: communityForm.banner_url || null,
      });
      setCommunity(res.data.community);
      setEditingCommunity(false);
    } catch {
      setError("Could not update community.");
    }
  }

  async function deleteCommunity() {
    if (!window.confirm(`Delete r/${community.name}? This cannot be undone.`)) return;
    await api.delete(`/communities/${community.id}`);
    navigate("/communities");
  }

  function switchSort(next) {
    if (next === sort) return;
    setSort(next);
    setError("");
    setPosts([]);
    setNextCursor(null);
  }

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

  async function handleCreate(e) {
    e.preventDefault();
    setError("");
    try {
      const res = await api.post("/communities", {
        name: form.name,
        title: form.title,
        description: form.description,
        image: form.image || null,
        banner_url: form.banner_url || null,
        visibility: "public",
      });
      setCommunities((prev) => [res.data.community, ...prev]);
      setForm({ name: "", title: "", description: "", image: "", banner_url: "" });
      setShowCreate(false);
    } catch (err) {
      setError(err.response?.status === 401 ? "Log in to create a community." : "Could not create community.");
    }
  }

  const isCreator = me && community && String(me.id) === String(community.creator);

  if (name) {
    return (
      <div className="feed">
        {community?.banner_url && (
          <img className="profile-banner" src={community.banner_url} alt="" />
        )}
        <div className="comm-header">
          <div className="comm-identity">
            <Avatar src={community?.image} name={name} size={64} />
            <div>
              <h1>{community?.title || `r/${name}`}</h1>
              <p className="comm-meta">r/{name} · {community?.member_count ?? 0} members</p>
              {community?.description && <p className="comm-description">{community.description}</p>}
              <Link to="/communities" className="comm-back">← All communities</Link>
            </div>
          </div>
          {community && (
            <div className="post-owner-actions">
              {isCreator && (
                <>
                  <button type="button" className="footer-button" onClick={startEditCommunity}>Edit</button>
                  <button type="button" className="footer-button" onClick={deleteCommunity}>Delete</button>
                </>
              )}
              {!isCreator && (
                <button type="button" className="nav-login-btn" onClick={toggleJoin}>
                  {joined ? "Leave" : "Join"}
                </button>
              )}
            </div>
          )}
        </div>
        {editingCommunity && (
          <form className="comm-create-form" onSubmit={saveCommunity}>
            <input
              required
              placeholder="Title"
              value={communityForm.title}
              onChange={(e) => setCommunityForm((f) => ({ ...f, title: e.target.value }))}
            />
            <input
              placeholder="Description"
              value={communityForm.description}
              onChange={(e) => setCommunityForm((f) => ({ ...f, description: e.target.value }))}
            />
            <label className="comm-icon-picker">
              Icon
              <Avatar src={communityForm.image} name={community.name} size={48} />
              <input type="file" accept="image/*" onChange={pickCommunityImage} />
            </label>
            <label className="comm-icon-picker">
              Banner
              {communityForm.banner_url && <img className="profile-banner" src={communityForm.banner_url} alt="" />}
              <input type="file" accept="image/*" onChange={pickCommunityBanner} />
            </label>
            <div className="post-owner-actions">
              <button type="submit" className="nav-login-btn">Save</button>
              <button type="button" className="footer-button" onClick={() => setEditingCommunity(false)}>Cancel</button>
            </div>
          </form>
        )}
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
          <label className="comm-icon-picker">
            Icon
            {form.image && <Avatar src={form.image} name={form.name || "c"} size={48} />}
            <input type="file" accept="image/*" onChange={pickNewCommunityImage} />
          </label>
          <label className="comm-icon-picker">
            Banner
            {form.banner_url && <img className="profile-banner" src={form.banner_url} alt="" />}
            <input type="file" accept="image/*" onChange={pickNewCommunityBanner} />
          </label>
          <button type="submit" className="feed-more">Create community</button>
        </form>
      )}

      {loading && <p className="feed-msg">Loading...</p>}
      {error && <p className="feed-msg">{error}</p>}

      <div className="comm-list">
        {communities.map((c) => (
          <Link key={c.id} to={`/r/${c.name}`} className="comm-card comm-card-row">
            <Avatar src={c.image} name={c.name} size={40} />
            <div>
              <strong>r/{c.name}</strong>
              {c.description && <p>{c.description}</p>}
              <span>{c.member_count ?? 0} members</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
