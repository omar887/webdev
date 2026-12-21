import { useEffect, useState } from "react";
import { getFeed } from "./api/axios";
import Post from "./Posts";

const PAGE = 25;

// Popular feed page showing public Hot or Top (All time) posts with cursor pagination.
export default function Popular() {
  const [sort, setSort] = useState("hot");
  const [posts, setPosts] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  // Switches sort tab and resets previous posts before fetching.
  function switchSort(next) {
    if (next === sort) return;
    setSort(next);
    setLoading(true);
    setError("");
    setPosts([]);
    setNextCursor(null);
  }

  useEffect(() => {
    let cancelled = false;

    getFeed(sort, undefined, PAGE)
      .then((data) => {
        if (cancelled) return;
        setPosts(data.posts);
        setNextCursor(data.nextCursor);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setError("Could not load posts.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sort]);

  // Loads the next keyset page of posts and appends them.
  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const data = await getFeed(sort, nextCursor, PAGE);
      setPosts((prev) => prev.concat(data.posts));
      setNextCursor(data.nextCursor);
    } catch (err) {
      console.error(err);
      setError("Could not load more posts.");
    }
    setLoadingMore(false);
  }

  return (
    <div className="feed">
      <div className="feed-tabs">
        <button type="button" className={sort === "hot" ? "active" : ""} onClick={() => switchSort("hot")}>
          Hot
        </button>
        <button type="button" className={sort === "top" ? "active" : ""} onClick={() => switchSort("top")}>
          All time
        </button>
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
