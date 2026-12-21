import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import api from "./api/axios";
import Avatar from "./components/Avatar";
import { HomeFillIcon, PopularIcon, CommunitiesIcon, SearchIcon, ChatIcon, CommunityFillIcon } from "./RedditIcons";

export default function Sidebar() {
  const [mine, setMine] = useState([]);
  const location = useLocation();

  useEffect(() => {
    api.get("/users/me/communities")
      .then((r) => setMine(r.data.communities))
      .catch(() => setMine([]));
  }, [location.pathname]);

  return (
    <aside className="sidebar">
      <NavLink to="/" end><HomeFillIcon /> Home</NavLink>
      <NavLink to="/popular"><PopularIcon /> Popular</NavLink>
      <NavLink to="/communities"><CommunitiesIcon /> Communities</NavLink>
      <NavLink to="/search"><SearchIcon /> Search</NavLink>
      <NavLink to="/chat"><ChatIcon /> Chat</NavLink>
      {mine.length > 0 && <p>My communities</p>}
      {mine.map((c) => (
        <NavLink key={c.id} to={`/r/${c.name}`} className="sidebar-community">
          {c.image && <Avatar src={c.image} name={c.name} size={20} />}
          {!c.image && <CommunityFillIcon />}
          r/{c.name}
        </NavLink>
      ))}
    </aside>
  );
}
