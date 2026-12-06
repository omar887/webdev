import placeholder from './assets/mariplush.jpg'
import api from './api/axios'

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

export default function Comment({ comment }){

    async function vote(isUpvote){
        try {
            const res = await api.post(`/comments/${comment.id}/vote`,{isUpvote});
        } catch (err) {
            console.error(err);
        }
    }
    async function upVote(){return await vote(true)}
    async function downVote(){return await vote(false)}

    return (
        <li class="comment">
            <div class="left">
                <img src={placeholder} alt="avatar"></img>
            </div>
            <div class="main">
                <div class="header">
                    <strong>{comment.username}</strong>
                    <p class="date">• {timeAgo(comment.created_at)}</p>
                </div>
                <p class="body">{comment.body}</p>
                <div class="panel">
                    <button onClick={upVote}>+</button>
                    {comment.upvotes}
                    <button onClick={downVote}>-</button>
                </div>
            </div>
        </li>
    )
}