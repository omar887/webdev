import { useEffect, useState } from "react";
import { getFeed, getRecommendedFeed } from "./api/axios";
import Post from "./Posts";

export default function Home() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("Recommended");

  useEffect(() => {
    let cancelled = false;

    getRecommendedFeed()
      .catch((err) => {
        if (err.response?.status !== 401) throw err;
        setTitle("Popular");
        return getFeed("hot", undefined, 25);
      })
      .then((data) => {
        if (cancelled) return;
        setError("");
        setPosts(data.posts);
      })
      .catch(() => {
        if (cancelled) return;
        setPosts([]);
        setError("Could not load feed.");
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
        <h1>{title}</h1>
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
