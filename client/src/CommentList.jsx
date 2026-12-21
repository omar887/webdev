import Comment from "./Comment";

export default function CommentList({ comments, onVote, onReply, onDelete, me, isMod }) {
  if (comments.length === 0) {
    return <p>No Comments Yet</p>;
  }
  return (
    <ul>
      {comments.map((c) => (
        <Comment
          key={c.id}
          comment={c}
          onVote={onVote}
          onReply={onReply}
          onDelete={onDelete}
          me={me}
          isMod={isMod}
        />
      ))}
    </ul>
  );
}
