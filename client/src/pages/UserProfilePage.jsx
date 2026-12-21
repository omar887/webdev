import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import api from "../api/axios";

// Formats account creation date into a short age label like "2y" or "4mo".
function formatAge(iso) {
  if (!iso) return "—";
  const days = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
  if (days >= 365) return `${Math.floor(days / 365)}y`;
  if (days >= 30) return `${Math.floor(days / 30)}mo`;
  return `${days}d`;
}

// Dark Reddit-style user profile page with Overview, Posts, Comments, Start Chat, and Edit Profile.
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

  // Opens or creates a direct chat with this user and navigates to /chat.
  async function handleStartChat() {
    try {
      await api.post("/conversations", { username: profile.username });
      navigate("/chat");
    } catch (err) {
      setStatusMsg(err.response?.status === 401 ? "Log in to start a chat." : "Could not start chat.");
    }
  }

  // Saves updated avatar and banner URLs for the signed-in owner.
  async function handleSaveProfile(e) {
    e.preventDefault();
    setStatusMsg("");
    try {
      await Promise.all([
        api.patch("/users/me/avatar", { avatarUrl }),
        api.patch("/users/me/banner", { bannerUrl }),
      ]);
      setProfile((prev) => ({ ...prev, avatar_url: avatarUrl, banner_url: bannerUrl }));
      setEditing(false);
      setStatusMsg("Profile updated.");
    } catch {
      setStatusMsg("Could not update profile.");
    }
  }

  async function handleLogout() {
    try {
      await api.post("/auth/logout");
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

  const items = tab === "posts" ? posts.map((p) => ({ ...p, _kind: "post" }))
    : tab === "comments" ? comments.map((c) => ({ ...c, _kind: "comment" }))
    : overview;

  return (
    <div className="profile-layout">
      <div className="profile-main">
        {profile.banner_url && (
          <img className="profile-banner" src={profile.banner_url} alt="" />
        )}

        <header className="profile-header">
          {profile.avatar_url ? (
            <img className="profile-avatar" src={profile.avatar_url} alt={profile.username} />
          ) : (
            <div className="profile-avatar profile-avatar-fallback">
              {profile.username[0]?.toUpperCase()}
            </div>
          )}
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
            {items.map((item) => (
              <article key={`${item._kind}:${item.id}`} className="profile-item">
                {item._kind === "post" ? (
                  <>
                    <div className="profile-item-meta">
                      <span className="pill">post</span>
                      {item.community_name && (
                        <Link to={`/r/${item.community_name}`}>r/{item.community_name}</Link>
                      )}
                      <span>{new Date(item.created_at).toLocaleDateString()}</span>
                    </div>
                    <Link className="profile-item-title" to={`/posts/${item.id}/comments`}>
                      {item.title}
                    </Link>
                    {item.body && <p className="profile-item-body">{item.body}</p>}
                    <p className="profile-item-stats">{item.score ?? 0} points · {item.comment_count ?? 0} comments</p>
                  </>
                ) : (
                  <>
                    <div className="profile-item-meta">
                      <span className="pill">comment</span>
                      <span>u/{profile.username} commented</span>
                      <span>{new Date(item.created_at).toLocaleDateString()}</span>
                    </div>
                    <p className="profile-item-body">{item.body}</p>
                    <p className="profile-item-stats">
                      {item.score ?? 0} points ·{" "}
                      <Link to={`/posts/${item.post_id}/comments`}>View thread</Link>
                    </p>
                  </>
                )}
              </article>
            ))}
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
            <span>Karma</span>
          </div>
          <div>
            <strong>{posts.length + comments.length}</strong>
            <span>Contributions</span>
          </div>
          <div>
            <strong>{formatAge(profile.created_at)}</strong>
            <span>Account Age</span>
          </div>
        </div>

        {statusMsg && <p className="feed-msg">{statusMsg}</p>}

        {editing && (
          <form className="profile-edit-form" onSubmit={handleSaveProfile}>
            <label>
              Avatar URL
              <input value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://..." />
            </label>
            <label>
              Banner URL
              <input value={bannerUrl} onChange={(e) => setBannerUrl(e.target.value)} placeholder="https://..." />
            </label>
            <button type="submit" className="nav-login-btn">Save</button>
          </form>
        )}
      </aside>
    </div>
  );
}
