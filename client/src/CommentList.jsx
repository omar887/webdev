import Comment from "./Comment";

export default function CommentList({ comments }) {
  if (comments.length === 0){
    return (
        <p>No Comments Yet</p>
    )
  }
  return (
    <ul>
      {comments.map((c) => (
        <Comment key={c.id} comment={c} />
      ))}
    </ul>
  );
}