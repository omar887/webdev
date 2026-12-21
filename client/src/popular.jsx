import { useEffect, useState } from "react";
import { getFeed } from "./api/axios";
import Post from "./Posts";

const PAGE = 25;

export default function Popular() {
  const [sort, setSort] = useState("hot");
  const [posts, setPosts] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  function describe(err) {
    if (err.response?.status === 401) return "Log in to see posts";
    return "Could not load posts";
  }


  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setPosts([]);

    getFeed(sort, 0, PAGE)
      .then((data) => {
        if (cancelled) return;
        setPosts(data.posts);
        setHasMore(data.hasMore);
        setNextOffset(data.nextOffset);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setError(describe(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sort]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const data = await getFeed(sort, nextOffset, PAGE);
      setPosts((prev) => prev.concat(data.posts));
      setHasMore(data.hasMore);
      setNextOffset(data.nextOffset);
    } catch (err) {
      console.error(err);
      setError(describe(err));
    }
    setLoadingMore(false);
  }

  return (
    <div className="feed">
      <div className="feed-tabs">
        <button className={sort === "hot" ? "active" : ""} onClick={() => setSort("hot")}>
          Hot
        </button>
        <button className={sort === "top" ? "active" : ""} onClick={() => setSort("top")}>
          All time
        </button>
      </div>

      {error && <p className="feed-msg">{error}</p>}
      {loading && <p className="feed-msg">Loading...</p>}
      {!loading && !error && posts.length === 0 && <p className="feed-msg">No posts yet</p>}

      {posts.map((p) => (
        <Post key={p.id} {...p} />
      ))}

      {!loading && hasMore && (
        <button className="feed-more" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? "Loading..." : "Load more"}
        </button>
      )}
    </div>
  );
}
