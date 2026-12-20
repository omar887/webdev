import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import  logo  from "./assets/better.png"
import api from "./api/axios";
import LogIn from "./LogIn";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api.get("/api/auth/me").then((r) => r.data.user),
    retry: false,
  });
}

export default function Navbar() {
  const [q, setQ] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const navigate = useNavigate();
  const { data: me } = useMe();

  function onSearch(e) {
    e.preventDefault();
    if (q.trim()) navigate(`/search?q=${encodeURIComponent(q.trim())}`);
  }

  return (
    <header className="navbar">
      <Link to="/" className="nav-logo"><img src={logo} alt="tidder" width="150" hight="100" /></Link>


      <form className="nav-search" onSubmit={onSearch}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
      </form>

      <div className="nav-right">
        <Link to="/chat">Chat</Link>
        {me ? <img className="nav-pfp" src={me.pfp || "/default-pfp.png"} alt="" />
            : <button onClick={() => setShowLogin(true)}>Log in</button>}
      </div>
      {showLogin && <LogIn onClose={() => setShowLogin(false)} />}
    </header>
  );
}