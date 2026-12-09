import { useState, useEffect } from 'react';
import { Routes, Route, useParams } from "react-router-dom";
import './App.css'
import './CommentStuff.css'
import CommentList from './CommentList';
import api from './api/axios'

function buildCommentTree(flat) {
    const map = {};
    flat.forEach((c) => (map[c.id] = { ...c, replies: [] }));
    const roots = [];
    flat.forEach((c) => {
      if (c.parent_id) map[c.parent_id]?.replies.push(map[c.id]);
      else roots.push(map[c.id]);
    });
    return roots;
}

function PostComments(){
  const { postId } = useParams();
  const [comments, setComments] = useState([]);

  function updateComment(list, id, data) {
    return list.map(c =>
      c.id === id ? { ...c, upvotes: data.upvotes, currentVote: data.currentVote } : c
    );
  }

  async function onVote(commentId, clicked, current) {
    const voted = current === clicked ? 0 : clicked;
    try {
        const res = await api.post(`/comments/${commentId}/vote`, { voted });
        setComments(prev => updateComment(prev, commentId, res.data));
    } catch (err) {
        console.error(err);
    }
  }

  useEffect(() => {
    api.get(`/posts/${postId}/comments`)
      .then((res) => setComments(res.data))
      .catch((err) => console.error(err));
  }, [postId]);

  return <CommentList comments = {buildCommentTree(comments)} onVote={onVote}/>
}

function App() {
  return (
    <Routes>
      <Route path="/posts/:postId/comments" element={<PostComments />} />
      {/* <Route path="/comments/:id" element={<PostComments />} /> */}
    </Routes>
  )
}

export default App
