import chat from "./assets/chat.png";
import { Link } from "react-router-dom";
import Votes from "./Votes";
import "./Posts.css";

// Renders a single post card with clickable author profile and thread links.
function Post(props) {
  const post_id = props.id ?? props.post_id;
  const username = props.username;
  const user_pfp = props.user_pfp;
  const title = props.title;
  const body = props.body;
  const media = props.media;
  const created_at = props.created_at;
  const votes = props.votes ?? 0;
  const user_vote = props.user_vote ?? 0;
  const comments_number = props.comments_number;

  return (
    <article className="post">
      <header className="post-header">
        {user_pfp && <img className="pfp" src={user_pfp} alt={`${username}'s avatar`} />}
        <Link to={`/u/${encodeURIComponent(username || "")}`} className="username">
          u/{username}
        </Link>
        <span className="dot">•</span>
        <span className="date">{created_at ? new Date(created_at).toLocaleDateString() : ""}</span>
      </header>

      <div className="post-body">
        <Link to={`/posts/${post_id}/comments`} className="title-link">
          <h3 className="title">{title}</h3>
        </Link>
        {body && <p className="text">{body}</p>}
        {media && <img className="media" src={media} alt={title} />}
      </div>

      <footer className="post-footer">
        <Votes
          type="post"
          id={post_id}
          initialVotes={votes}
          initialVote={user_vote}
          onVoteChange={props.onVoteChange}
        />

        <Link to={`/posts/${post_id}/comments`} className="footer-button">
          <img src={chat} alt="" width="16" /> {comments_number ?? 0}
        </Link>

        <button type="button" className="footer-button">Share</button>
      </footer>
    </article>
  );
}

export default Post;
