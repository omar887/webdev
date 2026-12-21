import { useEffect, useState } from "react";
import { getRecommendedFeed } from "./api/axios";
import Post from "./Posts";

export default function Home() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    getRecommendedFeed()
      .then((data) => {
        if (cancelled) return;
        setError("");
        setPosts(data.posts);
      })
      .catch((err) => {
        if (cancelled) return;
        setPosts([]);
        setError(
          err.response?.status === 401
            ? "Log in to see your recommended feed."
            : "Could not load recommended feed."
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="feed">
      <div className="comm-header">
        <h1>Recommended</h1>
      </div>

      {error && <p className="feed-msg">{error}</p>}
      {loading && <p className="feed-msg">Loading...</p>}
      {!loading && !error && posts.length === 0 && <p className="feed-msg">No posts yet.</p>}

      {posts.map((p) => (
        <Post key={p.id} {...p} />
      ))}
    </div>
  );
}
