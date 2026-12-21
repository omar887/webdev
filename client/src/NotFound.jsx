import { useState } from "react";
import { Link } from "react-router-dom";

const pics = Object.values(import.meta.glob("./assets/funny/*", { eager: true, import: "default" }));

export default function NotFound() {
  const [pic] = useState(() => pics[Math.floor(Math.random() * pics.length)]);

  return (
    <div>
      <h1>404 Not Found</h1>
      <img src={pic} alt="" width="400" />
      <Link to="/" style={{ display: "block", color: "#4fbcff" }}>Go home</Link>
    </div>
  );
}
