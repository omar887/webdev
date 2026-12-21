import { useEffect, useRef, useState } from "react";
import api from "./api/axios";
import { UpvoteIcon, UpvoteFillIcon, DownvoteIcon, DownvoteFillIcon } from "./RedditIcons";
import "./Votes.css";

function formatScore(n) {
  const num = Number(n) || 0;
  const abs = Math.abs(num);
  if (abs < 1000) return String(num);
  if (abs < 1000000) return `${(num / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${(num / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
}

export default function Votes({
  type = "post",
  id,
  initialVotes = 0,
  initialVote = 0,
  onVoteChange,
}) {
  const [score, setScore] = useState(Number(initialVotes) || 0);
  const [userVote, setUserVote] = useState(Number(initialVote) || 0);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(0);
  const [prevInit, setPrevInit] = useState({ id, initialVotes, initialVote });

  const lastReq = useRef(0);
  const saved = useRef({
    score: Number(initialVotes) || 0,
    userVote: Number(initialVote) || 0,
  });

  if (
    prevInit.id !== id ||
    prevInit.initialVotes !== initialVotes ||
    prevInit.initialVote !== initialVote
  ) {
    setPrevInit({ id, initialVotes, initialVote });
    if (pending === 0) {
      setScore(Number(initialVotes) || 0);
      setUserVote(Number(initialVote) || 0);
      setError("");
    }
  }

  useEffect(() => {
    if (pending === 0) {
      saved.current = { score, userVote };
    }
  }, [pending, score, userVote]);

  async function handleVote(e, dir) {
    e.stopPropagation();
    if (!id && id !== 0) return;

    const nextVote = userVote === dir ? 0 : dir;
    const nextScore = score + (nextVote - userVote);
    const reqId = ++lastReq.current;

    setPending((p) => p + 1);
    setError("");
    setUserVote(nextVote);
    setScore(nextScore);

    const path = type === "comment" ? `/comments/${id}/vote` : `/posts/${id}/vote`;

    try {
      const res = await api.post(path, { value: nextVote });
      if (reqId !== lastReq.current) return;

      const serverScore = Number(res.data.score ?? res.data.upvotes ?? nextScore);
      const serverVote = Number(res.data.userVote ?? nextVote);
      saved.current = { score: serverScore, userVote: serverVote };
      setScore(serverScore);
      setUserVote(serverVote);
      if (onVoteChange) onVoteChange(res.data);
    } catch (err) {
      if (reqId === lastReq.current) {
        setScore(saved.current.score);
        setUserVote(saved.current.userVote);
        if (err?.response?.status === 401) {
          setError("Log in to vote");
        }
      }
    } finally {
      setPending((p) => Math.max(0, p - 1));
    }
  }

  const isPost = type !== "comment";
  const boxClass = [
    "vote-box",
    isPost ? "post-vote" : "comment-vote",
    userVote === 1 ? "upvoted" : "",
    userVote === -1 ? "downvoted" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className="vote-wrap">
      <div className={boxClass}>
        <button
          type="button"
          className="vote-btn up"
          aria-label="Upvote"
          onClick={(e) => handleVote(e, 1)}
        >
          {userVote === 1 && <UpvoteFillIcon />}
          {userVote !== 1 && <UpvoteIcon />}
        </button>

        <span className="vote-count" title={String(score)}>
          {formatScore(score)}
        </span>

        <button
          type="button"
          className="vote-btn down"
          aria-label="Downvote"
          onClick={(e) => handleVote(e, -1)}
        >
          {userVote === -1 && <DownvoteFillIcon />}
          {userVote !== -1 && <DownvoteIcon />}
        </button>
      </div>
      {error && <span className="vote-msg">{error}</span>}
    </span>
  );
}
