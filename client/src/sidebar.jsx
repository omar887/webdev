import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import api from "./api/axios";

// Left navigation rail linking every main page inside Layout.
export default function Sidebar() {
  const [mine, setMine] = useState([]);

  useEffect(() => {
    api.get("/users/me/communities")
      .then((r) => setMine(r.data.communities))
      .catch(() => setMine([]));
  }, []);

  return (
    <aside className="sidebar">
      <NavLink to="/" end>Home</NavLink>
      <NavLink to="/popular">Popular</NavLink>
      <NavLink to="/communities">Communities</NavLink>
      <NavLink to="/search">Search</NavLink>
      <NavLink to="/chat">Chat</NavLink>
      {mine.length > 0 && <p>My communities</p>}
      {mine.map((c) => (
        <NavLink key={c.id} to={`/r/${c.name}`}>r/{c.name}</NavLink>
      ))}
    </aside>
  );
}
