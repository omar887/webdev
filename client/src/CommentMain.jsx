import { useState, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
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
  const [similar, setSimilar] = useState([]);

  function updateComment(list, id, data) {
    return list.map(c =>
      c.id === id ? { ...c, upvotes: data.score, currentVote: data.userVote } : c
    );
  }

  async function onVote(commentId, clicked, current) {
    const voted = current === clicked ? 0 : clicked;
    try {
        const res = await api.post(`/comments/${commentId}/vote`, { value: voted });
        setComments(prev => updateComment(prev, commentId, res.data));
    } catch (err) {
        console.error(err);
    }
  }

  useEffect(() => {
    api.get(`/posts/${postId}/comments`)
      .then((res) => setComments(res.data))
      .catch((err) => console.error(err));
    api.get(`/posts/${postId}/similar`)
      .then((res) => setSimilar(Array.isArray(res.data) ? res.data : []))
      .catch(() => setSimilar([]));
  }, [postId]);

  return (
    <div className="feed">
      <CommentList comments={buildCommentTree(comments)} onVote={onVote} />
      {similar.length > 0 && (
        <section className="comm-list" aria-label="Similar posts">
          <h3>Similar posts</h3>
          {similar.map((p) => (
            <Link key={p.id} to={`/posts/${p.id}/comments`} className="comm-card">
              <strong>{p.title}</strong>
              <span>{p.score ?? 0} points · {p.comment_count ?? 0} comments</span>
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}

export default PostComments
