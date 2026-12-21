import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import logo from "./assets/better.png";
import api from "./api/axios";
import SearchBar from "./components/SearchBar";
import LogIn from "./LogIn";

// Sticky top bar with Tidder logo, live autocomplete SearchBar, Chat, Profile, and Login.
export default function Navbar() {
  const [q, setQ] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [me, setMe] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    api.get("/auth/me")
      .then((r) => setMe(r.data.user))
      .catch(() => setMe(null));
  }, []);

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
          <Link to="/communities">Communities</Link>
          <Link to="/chat">Chat</Link>
          {me ? (
            <Link to={`/u/${encodeURIComponent(me.username)}`} className="nav-user">
              {me.avatar_url ? (
                <img className="nav-pfp" src={me.avatar_url} alt={me.username} />
              ) : (
                <span className="nav-pfp-fallback">{me.username[0]?.toUpperCase()}</span>
              )}
              <span>u/{me.username}</span>
            </Link>
          ) : (
            <button type="button" className="nav-login-btn" onClick={() => setShowLogin(true)}>
              Log in
            </button>
          )}
        </div>
      </header>

      {showLogin && (
        <LogIn
          onClose={() => setShowLogin(false)}
          onLogin={(user) => setMe(user)}
        />
      )}
    </>
  );
}
