
import chat from "./assets/chat.png";
import "./Post.css";

function Post(props) {
    const username = props.username
    const user_pfp = props.user_pfp
    const title = props.title
    const body = props.body
    const media = props.media
    const created_at = props.created_at
    const votes = props.votes
    const comments_number = props.comments_number
  return (
    <article className="post">
      <header className="post-header">
        <img className="pfp" src={user_pfp} alt={`${username}'s avatar`} />
        <span className="username">u/{username}</span>
        <span className="dot">•</span>
        <span className="date">{created_at}</span>
      </header>

      <div className="post-body">
        <h3 className="title">{title}</h3>
        {body && <p className="text">{body}</p>}
        {media && <img className="media" src={media} alt={title} />}
      </div>

      <footer className="post-footer">
        <div className="footer-button votes">
          <button type="button">▲</button>
          <span>{votes}</span>
          <button type="button">▼</button>
        </div>

        <button type="button" className="button">
          <img src={chat} alt="" width="16" /> {comments_number}
        </button>

        <button type="button" className="footer-button">Share</button>
      </footer>
    </article>
  );
}

export default Post;

