import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api from "../api/axios";
import { disconnectSocket } from "../api/socket";
import readImage from "../api/readImage";
import Post from "../Posts";
import Avatar from "../components/Avatar";

function formatAge(iso) {
  if (!iso) return "—";
  const days = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
  if (days >= 365) return `${Math.floor(days / 365)}y`;
  if (days >= 30) return `${Math.floor(days / 30)}mo`;
  return `${days}d`;
}

export default function UserProfilePage() {
  const { username } = useParams();
  const navigate = useNavigate();

  const [tab, setTab] = useState("overview");
  const [profile, setProfile] = useState(null);
  const [me, setMe] = useState(null);
  const [posts, setPosts] = useState([]);
  const [comments, setComments] = useState([]);
  const [loadedUser, setLoadedUser] = useState(null);
  const loading = loadedUser !== username;
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      api.get(`/users/${username}`),
      api.get(`/users/${username}/posts`),
      api.get(`/users/${username}/comments`),
      api.get("/auth/me").catch(() => ({ data: { user: null } })),
    ])
      .then(([uRes, pRes, cRes, meRes]) => {
        if (cancelled) return;
        const user = uRes.data.user;
        setError("");
        setProfile(user);
        setPosts(pRes.data.posts || []);
        setComments(cRes.data.comments || []);
        setMe(meRes.data?.user || null);
        setAvatarUrl(user.avatar_url || "");
        setBannerUrl(user.banner_url || "");
        setNewUsername(user.username);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.response?.status === 404 ? `User u/${username} not found.` : "Could not load profile.");
      })
      .finally(() => {
        if (!cancelled) setLoadedUser(username);
      });

    return () => {
      cancelled = true;
    };
  }, [username]);

  async function handleStartChat() {
    try {
      await api.post("/conversations", { username: profile.username });
      navigate("/chat");
    } catch (err) {
      setStatusMsg(err.response?.status === 401 ? "Log in to start a chat." : "Could not start chat.");
    }
  }

  async function pickAvatar(e) {
    const file = e.target.files[0];
    if (!file) return;
    setStatusMsg("");
    try {
      setAvatarUrl(await readImage(file, 256));
    } catch (err) {
      setStatusMsg(err.message || "Could not read image.");
    }
  }

  async function pickBanner(e) {
    const file = e.target.files[0];
    if (!file) return;
    setStatusMsg("");
    try {
      setBannerUrl(await readImage(file, 1200));
    } catch (err) {
      setStatusMsg(err.message || "Could not read image.");
    }
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    setStatusMsg("");
    try {
      await api.patch("/users/me/avatar", { avatarUrl });
      await api.patch("/users/me/banner", { bannerUrl });
      if (newUsername !== profile.username) {
        await api.patch("/users/me/username", { username: newUsername });
      }
      window.location.href = `/u/${newUsername}`;
    } catch (err) {
      setStatusMsg(err.response?.data?.error || "Could not update profile.");
    }
  }

  async function handleLogout() {
    try {
      await api.post("/auth/logout");
      disconnectSocket();
      window.location.href = "/";
    } catch {
      setStatusMsg("Could not log out.");
    }
  }

  if (loading) return <p className="feed-msg">Loading profile...</p>;
  if (error) return <p className="feed-msg">{error}</p>;
  if (!profile) return null;

  const isMe = me && String(me.id) === String(profile.id);
  const overview = [
    ...posts.map((p) => ({ ...p, _kind: "post" })),
    ...comments.map((c) => ({ ...c, _kind: "comment" })),
  ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  let items = overview;
  if (tab === "posts") {
    items = posts.map((p) => ({ ...p, _kind: "post" }));
  }
  if (tab === "comments") {
    items = comments.map((c) => ({ ...c, _kind: "comment" }));
  }

  return (
    <div className="profile-layout">
      <div className="profile-main">
        {profile.banner_url && (
          <img className="profile-banner" src={profile.banner_url} alt="" />
        )}

        <header className="profile-header">
          <Avatar src={profile.avatar_url} name={profile.username} size={72} />
          <div>
            <h1>{profile.username}</h1>
            <p className="profile-handle">u/{profile.username}</p>
          </div>
        </header>

        <div className="feed-tabs profile-tabs">
          <button type="button" className={tab === "overview" ? "active" : ""} onClick={() => setTab("overview")}>
            Overview
          </button>
          <button type="button" className={tab === "posts" ? "active" : ""} onClick={() => setTab("posts")}>
            Posts ({posts.length})
          </button>
          <button type="button" className={tab === "comments" ? "active" : ""} onClick={() => setTab("comments")}>
            Comments ({comments.length})
          </button>
        </div>

        {items.length === 0 ? (
          <p className="feed-msg">No {tab === "overview" ? "activity" : tab} yet.</p>
        ) : (
          <div className="profile-feed">
            {items.map((item) => {
              if (item._kind === "post") {
                return (
                  <Post
                    key={`post:${item.id}`}
                    id={item.id}
                    title={item.title}
                    body={item.body}
                    media={item.url}
                    username={profile.username}
                    user_pfp={profile.avatar_url}
                    votes={item.score}
                    comments_number={item.comment_count}
                    created_at={item.created_at}
                  />
                );
              }
              return (
                <article key={`comment:${item.id}`} className="profile-item">
                  <div className="profile-item-meta">
                    <Avatar src={profile.avatar_url} name={profile.username} size={20} />
                    <span>u/{profile.username} commented</span>
                    <span>{new Date(item.created_at).toLocaleDateString()}</span>
                  </div>
                  <p className="profile-item-body">{item.body}</p>
                  <p className="profile-item-stats">
                    {item.score ?? 0} points ·{" "}
                    <Link to={`/posts/${item.post_id}/comments`}>View thread</Link>
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <aside className="profile-card">
        <h2>{profile.username}</h2>
        <div className="profile-actions">
          {isMe ? (
            <>
              <button type="button" className="feed-more" onClick={() => setEditing((v) => !v)}>
                {editing ? "Cancel" : "Edit profile"}
              </button>
              <button type="button" className="feed-more" onClick={handleLogout}>
                Log out
              </button>
            </>
          ) : (
            <button type="button" className="feed-more" onClick={handleStartChat}>
              Start Chat
            </button>
          )}
        </div>

        <div className="profile-stats-grid">
          <div>
            <strong>{profile.karma ?? 0}</strong>
            <span>Souls</span>
          </div>
          <div>
            <strong>{posts.length + comments.length}</strong>
            <span>Contributions</span>
          </div>
          <div>
            <strong>{formatAge(profile.createdAt)}</strong>
            <span>Account Age</span>
          </div>
        </div>

        {statusMsg && <p className="feed-msg">{statusMsg}</p>}

        {editing && (
          <form className="profile-edit-form" onSubmit={handleSaveProfile}>
            <label>
              Username
              <input value={newUsername} onChange={(e) => setNewUsername(e.target.value)} />
            </label>
            <label>
              Avatar
              <Avatar src={avatarUrl} name={profile.username} size={64} />
              <input type="file" accept="image/*" onChange={pickAvatar} />
            </label>
            <label>
              Banner
              {bannerUrl && <img className="profile-banner" src={bannerUrl} alt="" />}
              <input type="file" accept="image/*" onChange={pickBanner} />
            </label>
            <button type="submit" className="nav-login-btn">Save</button>
          </form>
        )}
      </aside>
    </div>
  );
}
