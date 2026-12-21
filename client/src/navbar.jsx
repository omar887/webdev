import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import logo from "./assets/better.png";
import api from "./api/axios";
import LogIn from "./LogIn";

export default function Navbar() {
  const [q, setQ] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [me, setMe] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    api.get("/api/auth/me")
      .then((r) => setMe(r.data.user))
      .catch(() => setMe(null));
  }, []);

  function onSearch(e) {
    e.preventDefault();
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  }

  return (
    <>
      <header className="navbar">
        <Link to="/" className="nav-logo"><img src={logo} alt="tidder" width="200" height="75" /></Link>



        <form className="nav-search" onSubmit={onSearch}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
        </form>

        <div className="nav-right">
          <Link to="/chat">Chat</Link>
          {me ? (
            <img className="nav-pfp" src={me.avatar_url || "/default-pfp.png"} alt="" />
          ) : (
            <button onClick={() => setShowLogin(true)}>Log in</button>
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