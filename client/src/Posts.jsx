import { useState } from "react";
import { Link } from "react-router-dom";
import { CommentIcon, ShareIcon } from "./RedditIcons";
import Votes from "./Votes";
import Avatar from "./components/Avatar";
import "./Posts.css";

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
  const [copied, setCopied] = useState(false);

  async function share() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/posts/${post_id}/comments`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <article className="post">
      <header className="post-header">
        <Avatar src={user_pfp} name={username} size={24} />
        {community_name && (
          <>
            <Link to={`/r/${community_name}`} className="community-link">
              r/{community_name}
            </Link>
            <span className="dot">•</span>
          </>
        )}
        <Link to={`/u/${username}`} className="username">
          u/{username}
        </Link>
        <span className="dot">•</span>
        <span className="date">{created_at ? new Date(created_at).toLocaleDateString() : ""}</span>
      </header>

      <Link to={`/posts/${post_id}/comments`} className="post-body title-link">
        <h3 className="title">{title}</h3>
        {body && <p className="text">{body}</p>}
        {media && <img className="media" src={media} alt={title} />}
      </Link>

      <footer className="post-footer">
        <Votes
          type="post"
          id={post_id}
          initialVotes={votes}
          initialVote={user_vote}
          onVoteChange={props.onVoteChange}
        />

        <Link to={`/posts/${post_id}/comments`} className="footer-button">
          <CommentIcon /> {comments_number}
        </Link>

        <button type="button" className="footer-button" onClick={share}>
          <ShareIcon /> {copied ? "Link copied" : "Share"}
        </button>
      </footer>
    </article>
  );
}

export default Post;
