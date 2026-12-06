import placeholder from './assets/mariplush.jpg'
import upvote from './assets/reddit-upvote-light.png'
import upvoteHover from './assets/reddit-upvote.png'
import downvote from './assets/reddit-downvote-light.png'
import downvoteHover from './assets/reddit-downvote.png'
import api from './api/axios'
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

export default function Comment({ comment, onVote }){

    async function vote(isUpvote){
        try {
            const res = await api.post(`/comments/${comment.id}/vote`,{isUpvote});
            onVote(res.data)
        } catch (err) {
            console.error(err);
        }
    }

    console.log(comment.replies.length)

    return (
        <li className="comment">
            <div className="left">
                <img src={placeholder} alt="avatar"></img>
            </div>
            <div className="main">
                <div className="header">
                    <strong>{comment.username}</strong>
                    <p className="date">• {timeAgo(comment.created_at)}</p>
                </div>
                <p className="body">{comment.body}</p>
                <div className="panel">
                    <div className="small-panel">
                        <button onClick={() => vote(true)}>
                            <img src={upvote} className="normal"/>
                            <img src={upvoteHover} className="hover"/>
                        </button>
                        <p className="vote-count">{comment.upvotes}</p>
                        <button onClick={() => vote(false)}>
                            <img src={downvote} className="normal"/>
                            <img src={downvoteHover} className="hover"/>
                        </button>
                    </div>
                    <div className='small-panel'>
                        <button>
                            <img src={downvote} className="normal"/>
                            <img src={downvoteHover} className="hover"/>
                        </button>
                        <p className='reply-label'>Reply</p>
                    </div>
                </div>
                {comment.replies.length > 0 && (
                    <CommentList comments={comment.replies} onVote={onVote} />
                )}
            </div>
        </li>
    )
}