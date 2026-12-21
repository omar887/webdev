import { useState, useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import CommentList from './CommentList';
import Post from './Posts';
import PostAI from './PostAI';
import api from './api/axios'
import checkImage from './api/checkImage'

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
  // A new post starts with fresh comments, drafts and AI history.
  return <PostDetails key={postId} postId={postId} />;
}

function PostDetails({ postId }) {
  const [post, setPost] = useState(null);
  const [postError, setPostError] = useState("");
  const [comments, setComments] = useState(null);
  const [commentError, setCommentError] = useState("");
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [similar, setSimilar] = useState([]);
  const [me, setMe] = useState(null);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ title: "", body: "", image_url: "" });
  const [editError, setEditError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    api.get("/auth/me")
      .then(res => setMe(res.data.user))
      .catch(() => setMe(null));
  }, []);

  function startEdit() {
    setEditForm({ title: post.title, body: post.body || "", image_url: post.media || "" });
    setEditError("");
    setEditing(true);
  }

  async function saveEdit(event) {
    event.preventDefault();
    setEditError("");
    if (editForm.image_url && !(await checkImage(editForm.image_url))) {
      setEditError("That link is not an image.");
      return;
    }
    try {
      await api.patch(`/posts/${postId}`, {
        title: editForm.title,
        body: editForm.body,
        image_url: editForm.image_url || undefined,
      });
      const { data } = await api.get(`/posts/${postId}`);
      setPost(previous => ({ ...previous, ...data }));
      setEditing(false);
    } catch (err) {
      setEditError(err.response?.data?.error || "Could not save your changes.");
    }
  }

  async function deletePost() {
    if (!window.confirm("Delete this post?")) return;
    await api.delete(`/posts/${postId}`);
    navigate("/");
  }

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
    let cancelled = false;
    async function loadPost() {
      try {
        const { data } = await api.get(`/posts/${postId}`, { timeout: 10000 });
        if (cancelled) return;
        const [vote, community] = await Promise.all([
          api.get(`/posts/${postId}/vote`, { timeout: 4000 }).catch(() => null),
          data.community_id && !data.community_name
            ? api.get(`/communities/${data.community_id}`, { timeout: 4000 }).catch(() => null)
            : null,
        ]);
        if (cancelled) return;
        setPost({
          ...data,
          community_name: data.community_name || community?.data.community?.name,
          votes: vote?.data.score ?? data.votes,
          user_vote: vote?.data.userVote ?? data.user_vote,
        });
        api.get(`/posts/${postId}/similar`)
          .then(res => setSimilar(Array.isArray(res.data) ? res.data : []))
          .catch(() => setSimilar([]));
        api.get(`/posts/${postId}/comments`)
          .then(res => setComments(res.data))
          .catch(() => setCommentError("Could not load comments."));
      } catch (err) {
        if (cancelled) return;
        const status = err.response?.status;
        if (status === 401) setPostError("Log in to view this post.");
        else if (status === 404) setPostError("Post not found.");
        else setPostError("Could not load this post.");
      }
    }
    loadPost();
    return () => { cancelled = true; };
  }, [postId]);

  async function submitComment(event) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || posting) return;
    setPosting(true);
    setCommentError("");
    try {
      const created = await api.post(`/posts/${postId}/comments`, { body });
      setDraft("");
      const refreshed = await api.get(`/posts/${postId}/comments`).catch(() => null);
      setComments(previous => refreshed ? refreshed.data : [...previous, created.data]);
    } catch {
      setCommentError("Could not post your comment. Please try again.");
    } finally {
      setPosting(false);
    }
  }

  async function submitReply(parent_id, body) {
    const { data } = await api.post(`/posts/${postId}/comments`, { body, parent_id });
    setComments(previous => [...previous, data]);
  }

  const isOwner = me && me.username === post?.username;

  if (postError) return <p role="alert" className="feed-msg">{postError}</p>;
  if (!post) return <p className="feed-msg">Loading post...</p>;

  return (
    <div className="feed post-details">
      <Post {...post} comments_number={comments?.length ?? post.comments_number} />
      {isOwner && !editing && (
        <div className="post-owner-actions">
          <button type="button" className="footer-button" onClick={startEdit}>Edit post</button>
          <button type="button" className="footer-button" onClick={deletePost}>Delete post</button>
        </div>
      )}
      {editing && (
        <form className="comm-create-form" onSubmit={saveEdit}>
          <input
            required
            placeholder="Title"
            value={editForm.title}
            onChange={event => setEditForm(f => ({ ...f, title: event.target.value }))}
          />
          <textarea
            rows={5}
            placeholder="Body"
            value={editForm.body}
            onChange={event => setEditForm(f => ({ ...f, body: event.target.value }))}
          />
          <input
            type="url"
            placeholder="Image URL"
            value={editForm.image_url}
            onChange={event => setEditForm(f => ({ ...f, image_url: event.target.value }))}
          />
          {editError && <p role="alert" className="feed-msg">{editError}</p>}
          <div className="post-owner-actions">
            <button type="submit" className="nav-login-btn">Save</button>
            <button type="button" className="footer-button" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
      <PostAI postId={postId} />
      <form className="comment-form" onSubmit={submitComment}>
        <textarea
          aria-label="Write a comment"
          placeholder="Write a comment here..."
          rows={2}
          value={draft}
          onChange={event => setDraft(event.target.value)}
          disabled={posting || !comments}
        />
        <button disabled={posting || !comments || !draft.trim()}>
          {posting ? "Posting..." : "Comment"}
        </button>
      </form>
      {commentError && <p role="alert">{commentError}</p>}
      {!comments && !commentError && <p className="feed-msg">Loading comments...</p>}
      {comments && <CommentList comments={buildCommentTree(comments)} onVote={onVote} onReply={submitReply} />}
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
