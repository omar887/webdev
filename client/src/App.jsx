import { useState, useEffect } from 'react';
import { Routes, Route, useParams } from "react-router-dom";
import './App.css'
import './CommentStuff.css'
import PostComments from './CommentMain'

function App() {
  return (
    <Routes>
      <Route path="/posts/:postId/comments" element={<PostComments />} />
    </Routes>
  )
}

export default App
