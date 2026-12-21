import { Link } from "react-router-dom";
import chat from "./assets/chat.png";
import Votes from "./Votes";
import "./Posts.css";

// Renders a Reddit-style dark post card with clickable community, author, and thread links.
function Post(props) {
  const post_id = props.id ?? props.post_id;
  const username = props.username || "deleted";
  const user_pfp = props.user_pfp;
  const community_name = props.community_name;
  const title = props.title;
  const body = props.body;
  const media = props.media;
  const created_at = props.created_at;
  const votes = props.votes ?? 0;
  const user_vote = props.user_vote ?? 0;
  const comments_number = props.comments_number ?? 0;

  return (
    <article className="post">
      <header className="post-header">
        {user_pfp ? (
          <img className="pfp" src={user_pfp} alt={`${username}'s avatar`} />
        ) : (
          <span className="pfp-fallback">{(community_name || username)[0]?.toUpperCase()}</span>
        )}
        {community_name && (
          <>
            <Link to={`/r/${encodeURIComponent(community_name)}`} className="community-link">
              r/{community_name}
            </Link>
            <span className="dot">•</span>
          </>
        )}
        <Link to={`/u/${encodeURIComponent(username)}`} className="username">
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
          <img src={chat} alt="" width="15" /> {comments_number}
        </Link>

        <button
          type="button"
          className="footer-button"
          onClick={() => navigator.clipboard?.writeText(`${window.location.origin}/posts/${post_id}/comments`)}
        >
          Share
        </button>
      </footer>
    </article>
  );
}

export default Post;
