import { Routes, Route, Navigate } from "react-router-dom";
import "./App.css";
import "./CommentStuff.css";
import PostComments from "./CommentMain";
import Chat from "./Chat";
import LogIn from "./LogIn";
import SignUp from "./SignUp";

function App() {
  return (
    <Routes>
      <Route path="/posts/:postId/comments" element={<PostComments />} />
      <Route path="/chat" element={<Chat />} />
      <Route path="/login" element={<LogIn />} />
      <Route path="/register" element={<SignUp />} />
      <Route path="/signup" element={<Navigate to="/register" replace />} />
    </Routes>
  );
}

export default App;
