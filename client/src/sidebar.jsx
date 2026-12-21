import { NavLink } from "react-router-dom";

// Left navigation rail linking every main page inside Layout.
export default function Sidebar() {
  return (
    <aside className="sidebar">
      <NavLink to="/" end>Home</NavLink>
      <NavLink to="/popular">Popular</NavLink>
      <NavLink to="/communities">Communities</NavLink>
      <NavLink to="/search">Search</NavLink>
      <NavLink to="/chat">Chat</NavLink>
    </aside>
  );
}
