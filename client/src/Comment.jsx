import { useState } from 'react'
import upvote from './assets/reddit-upvote-light.png'
import upvoteFill from './assets/reddit-upvote.png'
import downvote from './assets/reddit-downvote-light.png'
import downvoteFill from './assets/reddit-downvote.png'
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

export default function Comment({ comment, onVote, onReply }){
    const [replying, setReplying] = useState(false)
    const [reply, setReply] = useState("")

    async function submitReply(event) {
        event.preventDefault()
        await onReply(comment.id, reply)
        setReply("")
        setReplying(false)
    }

    return (
        <li className="comment">
            <div className="left">
                {comment.avatar_url ? (
                    <img src={comment.avatar_url} alt="avatar"></img>
                ) : (
                    <span className="pfp-fallback">{comment.username[0]?.toUpperCase()}</span>
                )}
            </div>
            <div className="main">
                <div className="header">
                    <strong>{comment.username}</strong>
                    <p className="date">• {timeAgo(comment.created_at)}</p>
                </div>
                <p className="body">{comment.body}</p>
                <div className="panel">
                    <div className="small-panel">
                        <button onClick={() => onVote(comment.id, 1, comment.currentVote)}>
                            <img src={comment.currentVote === 1 ? upvoteFill : upvote} className="normal"/>
                            <img src={upvoteFill} className="hover"/>
                        </button>
                        <p className="vote-count">{comment.upvotes}</p>
                        <button onClick={() => onVote(comment.id, -1, comment.currentVote)}>
                            <img src={comment.currentVote === -1 ? downvoteFill : downvote} className="normal"/>
                            <img src={downvoteFill} className="hover"/>
                        </button>
                    </div>
                    <div className='small-panel'>
                        <button onClick={() => setReplying(!replying)}>
                            <img src={downvote} className="normal"/>
                            <img src={downvoteFill} className="hover"/>
                        </button>
                        <p className='reply-label'>Reply</p>
                    </div>
                </div>
                {replying && (
                    <form className="comment-form" onSubmit={submitReply}>
                        <textarea rows={2} value={reply} onChange={event => setReply(event.target.value)} />
                        <button disabled={!reply.trim()}>Reply</button>
                    </form>
                )}
                {comment.replies.length > 0 && (
                    <CommentList comments={comment.replies} onVote={onVote} onReply={onReply} />
                )}
            </div>
        </li>
    )
}