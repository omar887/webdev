import { NavLink } from "react-router-dom";

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <NavLink to="/">Home</NavLink>
      <NavLink to="/popular">Popular</NavLink>
      <NavLink to="/chat">Chat</NavLink>
    </aside>
  );
}