import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import logo from "./assets/better.png";
import api from "./api/axios";
import SearchBar from "./components/SearchBar";
import LogIn from "./LogIn";
import NotificationList from "./NotificationList";
import { socket, connectSocket } from "./api/socket";
import { ChatIcon, CommunitiesIcon, AddSquareIcon, NotificationsIcon } from "./RedditIcons";

// Sticky top bar with Tidder logo, live autocomplete SearchBar, Chat, Profile, and Login.
export default function Navbar() {
  const [q, setQ] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [me, setMe] = useState(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const [unread, setUnread] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    api.get("/auth/me")
      .then((r) => setMe(r.data.user))
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    if (!me) return;
    api.get("/notifications")
      .then((r) => setUnread(r.data.notifications.filter((n) => !n.is_read).length))
      .catch(() => {});

    connectSocket();
    function onNotification() {
      setUnread((u) => u + 1);
    }
    socket.on("notification", onNotification);
    return () => socket.off("notification", onNotification);
  }, [me]);

  // Navigates to /search when the user submits a query or picks an autocomplete item.
  function handleSearchSubmit(term) {
    const clean = String(term ?? q).trim();
    if (clean) navigate(`/search?q=${encodeURIComponent(clean)}`);
  }

  return (
    <>
      <header className="navbar">
        <Link to="/" className="nav-logo">
          <img src={logo} alt="tidder" width="160" height="60" />
        </Link>

        <div className="nav-search">
          <SearchBar value={q} onChange={setQ} onSubmit={handleSearchSubmit} />
        </div>

        <div className="nav-right">
          <Link to="/chat" className="nav-icon" title="Chat"><ChatIcon /></Link>
          <Link to="/communities" className="nav-icon" title="Communities"><CommunitiesIcon /></Link>
          {me && <Link to="/submit" className="nav-icon" title="Create Post"><AddSquareIcon /> Create</Link>}
          {me && (
            <button type="button" className="nav-icon" title="Notifications" onClick={() => setShowNotifications((s) => !s)}>
              <NotificationsIcon />{unread > 0 && <span className="nav-badge">{unread}</span>}
            </button>
          )}
          {me ? (
            <Link to={`/u/${me.username}`} className="nav-user">
              {me.avatarUrl ? (
                <img className="nav-pfp" src={me.avatarUrl} alt={me.username} />
              ) : (
                <span className="nav-pfp-fallback">{me.username[0]?.toUpperCase()}</span>
              )}
            </Link>
          ) : (
            <button type="button" className="nav-login-btn" onClick={() => setShowLogin(true)}>
              Log in
            </button>
          )}
        </div>
      </header>

      {showNotifications && <NotificationList onClose={() => setShowNotifications(false)} onRead={() => setUnread((u) => Math.max(0, u - 1))} onReadAll={() => setUnread(0)} />}

      {showLogin && (
        <LogIn
          onClose={() => setShowLogin(false)}
          onLogin={(user) => setMe(user)}
        />
      )}
    </>
  );
}
