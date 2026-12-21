import { useEffect, useState } from "react";
import { getFeed, getRecommendedFeed } from "./api/axios";
import Post from "./Posts";

const assets = "https://assets-bucket.deadlock-api.com/assets-api-res";
const heroes = [
  ["doorman", ["doorman_desperation_power4_01"]],
  ["priest", ["priest_desperation_power4_04"]],
  ["lash", ["lash_desperation_power4_05"]],
  ["gigawatt", ["gigawatt_desperation_power4_01"]],
  ["vampirebat", ["vampirebat_desperation_power4_01", "vampirebat_desperation_power4_02"]],
  ["shiv", ["shiv_desperation_power4_03"]],
];

function playLines(hero, lines, i = 0) {
  if (i >= lines.length) return;
  const audio = new Audio(`${assets}/sounds/vo/${hero}/${lines[i]}.mp3`);
  audio.onended = () => playLines(hero, lines, i + 1);
  audio.play();
}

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
          {heroes.map(([hero, lines]) => (
            <img key={hero} src={`${assets}/images/heroes/${hero}_card.webp`} alt="" onClick={() => playLines(hero, lines)} />
          ))}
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
