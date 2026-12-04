export default function Comment({ comment }){
    const username = comment.username
    const body = comment.body
    const created_at = comment.created_at
    const upvotes = comment.upvotes
    console.log(comment)
    console.log(username)
    return (
        <li>
            <p>{username} - {created_at}</p>
            <p>{body}</p>
            {upvotes}
        </li>
    )
}