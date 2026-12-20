import { Routes, Route } from "react-router-dom";
import "./App.css";
import "./CommentStuff.css";
import PostComments from "./CommentMain";
import Chat from "./Chat";

function App() {
  return (
    <Routes>
      <Route path="/posts/:postId/comments" element={<PostComments />} />
      <Route path="/chat" element={<Chat />} />
    </Routes>
  );
}

export default App;