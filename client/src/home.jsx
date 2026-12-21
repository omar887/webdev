import { useEffect, useState } from "react";
import api, { getFeed } from "./api/axios";
import Post from "./Posts";

// Home feed page supporting public Hot/New posts and personalized For You (logged in).
export default function Home() {
  const [tab, setTab] = useState("hot");
  const [posts, setPosts] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  // Switches tab and clears previous feed state before fetching.
  function switchTab(next) {
    if (next === tab) return;
    setTab(next);
    setLoading(true);
    setError("");
    setPosts([]);
    setNextCursor(null);
  }

  useEffect(() => {
    let cancelled = false;

    const req =
      tab === "foryou"
        ? api.get("/foryou").then((r) => ({
            posts: (r.data || []).map((p) => ({
              id: p.id,
              title: p.title,
              body: p.body || "",
              username: p.username || "deleted",
              votes: p.score ?? 0,
              comments_number: p.comment_count ?? 0,
              created_at: p.created_at,
            })),
            nextCursor: null,
          }))
        : getFeed(tab, undefined, 25);

    req
      .then((data) => {
        if (cancelled) return;
        setPosts(data.posts);
        setNextCursor(data.nextCursor);
      })
      .catch((err) => {
        if (cancelled) return;
        setPosts([]);
        setNextCursor(null);
        setError(err.response?.status === 401 ? "Log in to see your For You feed." : "Could not load feed.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tab]);

  // Appends the next keyset page for Hot/New feeds.
  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const data = await getFeed(tab, nextCursor, 25);
      setPosts((prev) => prev.concat(data.posts));
      setNextCursor(data.nextCursor);
    } catch {
      setError("Could not load more posts.");
    }
    setLoadingMore(false);
  }

  return (
    <div className="feed">
      <div className="feed-tabs">
        <button type="button" className={tab === "hot" ? "active" : ""} onClick={() => switchTab("hot")}>Hot</button>
        <button type="button" className={tab === "new" ? "active" : ""} onClick={() => switchTab("new")}>New</button>
        <button type="button" className={tab === "foryou" ? "active" : ""} onClick={() => switchTab("foryou")}>For You</button>
      </div>

      {error && <p className="feed-msg">{error}</p>}
      {loading && <p className="feed-msg">Loading...</p>}
      {!loading && !error && posts.length === 0 && <p className="feed-msg">No posts yet.</p>}

      {posts.map((p) => (
        <Post key={p.id} {...p} />
      ))}

      {!loading && nextCursor && (
        <button type="button" className="feed-more" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? "Loading..." : "Load more"}
        </button>
      )}
    </div>
  );
}
