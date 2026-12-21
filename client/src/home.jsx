import { useEffect, useState } from "react";
import { getFeed, getRecommendedFeed } from "./api/axios";
import Post from "./Posts";

const heroes = ["/deadlock/abrams.png", "/deadlock/haze.png", "/deadlock/infernus.png", "/deadlock/ivy.png", "/deadlock/greytalon.png", "/deadlock/dynamo.png"];

async function loadFeed() {
  try {
    const data = await getRecommendedFeed();
    return { title: "Recommended", posts: data.posts };
  } catch (err) {
    if (err.response?.status !== 401) throw err;
    const data = await getFeed("hot", undefined, 25);
    return { title: "Popular", posts: data.posts };
  }
}

export default function Home() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("Recommended");

  useEffect(() => {
    let cancelled = false;

    loadFeed()
      .then((feed) => {
        if (cancelled) return;
        setTitle(feed.title);
        setPosts(feed.posts);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load feed.");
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
      <div className="comm-header home-hero">
        <h1>{title}</h1>
        <div className="hero-strip">
          {heroes.map((src) => <img key={src} src={src} alt="" />)}
        </div>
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
