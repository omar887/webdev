import { Routes, Route, Navigate } from "react-router-dom";
import "./App.css";
import "./CommentStuff.css";
import PostComments from "./CommentMain";
import Chat from "./Chat";
import LogIn from "./LogIn";
import SignUp from "./SignUp";
import Layout from "./layout";
import Home from "./home";
import Search from "./sarch";

function App() {
  return (
    <Routes>

      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/search" element={<Search />} />
        <Route path="/posts/:postId/comments" element={<PostComments />} />
        <Route path="/chat" element={<Chat />} />
      </Route>

      <Route path="/posts/:postId/comments" element={<PostComments />} />
      <Route path="/chat" element={<Chat />} />
      <Route path="/login" element={<LogIn />} />
      <Route path="/register" element={<SignUp />} />
      <Route path="/signup" element={<Navigate to="/register" replace />} />
    </Routes>
  );
}

export default App;
