import { useState } from 'react'
import { Link } from 'react-router-dom'
import Avatar from './components/Avatar'
import { UpvoteIcon, UpvoteFillIcon, DownvoteIcon, DownvoteFillIcon, CommentIcon } from './RedditIcons'
import CommentList from './CommentList'

function timeAgo(dateString) {
    const seconds = Math.floor((Date.now() - new Date(dateString)) / 1000);
    if (seconds < 60) return "just now";
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} mo. ago`;
    return `${Math.floor(months / 12)}y ago`;
}

export default function Comment({ comment, onVote, onReply, onDelete, me, isMod }){
    const [replying, setReplying] = useState(false)
    const [reply, setReply] = useState("")
    const [posting, setPosting] = useState(false)
    const [error, setError] = useState("")
    const isOwner = me && me.username === comment.username
    const canDelete = !comment.deleted && (isOwner || isMod)

    async function submitReply(event) {
        event.preventDefault()
        setPosting(true)
        setError("")
        try {
            await onReply(comment.id, reply.trim())
            setReply("")
            setReplying(false)
        } catch {
            setError("Could not post your reply. Please try again.")
        } finally {
            setPosting(false)
        }
    }

    return (
        <li className="comment">
            <Link to={`/u/${comment.username}`} className="left">
                <Avatar src={comment.avatar_url} name={comment.username} size={32} />
            </Link>
            <div className="main">
                <div className="header">
                    <Link to={`/u/${comment.username}`} className="username">
                        <strong>{comment.username}</strong>
                    </Link>
                    <p className="date">• {timeAgo(comment.created_at)}</p>
                </div>
                <p className="body">{comment.body}</p>
                <div className="panel">
                    <div className="small-panel">
                        <button className={"up" + (comment.currentVote === 1 ? " voted" : "")} onClick={() => onVote(comment.id, 1, comment.currentVote)}>
                            {comment.currentVote === 1 ? <UpvoteFillIcon /> : <UpvoteIcon />}
                        </button>
                        <p className="vote-count">{comment.upvotes}</p>
                        <button className={"down" + (comment.currentVote === -1 ? " voted" : "")} onClick={() => onVote(comment.id, -1, comment.currentVote)}>
                            {comment.currentVote === -1 ? <DownvoteFillIcon /> : <DownvoteIcon />}
                        </button>
                    </div>
                    <button type="button" className="footer-button" aria-expanded={replying}
                        disabled={posting} onClick={() => setReplying(!replying)}>
                        <CommentIcon />
                        {replying ? "Cancel" : "Reply"}
                    </button>
                    {canDelete && onDelete && (
                        <button type="button" className="footer-button" onClick={() => onDelete(comment.id)}>
                            {isOwner ? "Delete" : "Remove comment"}
                        </button>
                    )}
                </div>
                {replying && (
                    <form className="comment-form" onSubmit={submitReply}>
                        <textarea rows={2} autoFocus aria-label="Write a reply" placeholder="Write a reply..."
                            disabled={posting} value={reply} onChange={event => setReply(event.target.value)} />
                        {error && <p role="alert">{error}</p>}
                        <button disabled={posting || !reply.trim()}>{posting ? "Posting..." : "Reply"}</button>
                    </form>
                )}
                {comment.replies.length > 0 && (
                    <CommentList comments={comment.replies} onVote={onVote} onReply={onReply} onDelete={onDelete} me={me} isMod={isMod} />
                )}
            </div>
        </li>
    )
}
