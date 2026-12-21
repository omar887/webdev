import { Routes, Route, Navigate } from "react-router-dom";
import "./general.css";
import "./App.css";
import "./CommentStuff.css";
import Layout from "./layout";
import Home from "./home";
import Popular from "./popular";
import SearchPage from "./pages/SearchPage";
import CommunitiesPage from "./pages/CommunitiesPage";
import UserProfilePage from "./pages/UserProfilePage";
import PostComments from "./CommentMain";
import SubmitPage from "./pages/SubmitPage";
import Chat from "./Chat";
import LogIn from "./LogIn";
import SignUp from "./SignUp";
import NotFound from "./NotFound";
import ChooseUsername from "./ChooseUsername";

// Main app router: Tidder Layout wraps all browsing pages; auth pages stand alone.
function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/popular" element={<Popular />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/communities" element={<CommunitiesPage />} />
        <Route path="/r/:name" element={<CommunitiesPage />} />
        <Route path="/u/:username" element={<UserProfilePage />} />
        <Route path="/posts/:postId/comments" element={<PostComments />} />
        <Route path="/submit" element={<SubmitPage />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="*" element={<NotFound />} />
      </Route>

      <Route path="/login" element={<LogIn />} />
      <Route path="/register" element={<SignUp />} />
      <Route path="/choose-username" element={<ChooseUsername />} />
      <Route path="/signup" element={<Navigate to="/register" replace />} />
    </Routes>
  );
}

export default App;
