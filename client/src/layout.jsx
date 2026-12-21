import { Outlet } from "react-router-dom";
import Navbar from "./navbar";
import Sidebar from "./sidebar";
import AIAssistant from "./AIAssistant";
import "./layout.css";

// Shared Tidder shell: sticky Navbar on top, Sidebar on the left, active page in Outlet.
export default function Layout() {
  return (
    <div className="app-shell">
      <Navbar />
      <div className="app-body">
        <Sidebar />
        <main className="app-content">
          <Outlet />
        </main>
      </div>
      <AIAssistant />
    </div>
  );
}
