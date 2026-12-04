import { useState, useEffect } from 'react';
import { Routes, Route, useParams } from "react-router-dom";
import './App.css'
import CommentList from './CommentList';
import api from './api/axios'

function PostComments(){
  const { postId } = useParams();
  const [comments, setComments] = useState([]);
  useEffect(() => {
    api.get(`/posts/${postId}/comments`)
      .then((res) => setComments(res.data))
      .catch((err) => console.error(err));
  }, [postId]);

  return <CommentList comments = {comments}/>
}

function App() {
  return (
    <div>
      <Routes>
        <Route path="/posts/:postId/comments" element={<PostComments />} />
      </Routes>
    </div>
  )
}

export default App
