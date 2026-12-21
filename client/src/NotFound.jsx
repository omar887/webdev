import { Link } from "react-router-dom";
import vyper from "./assets/vyper.png";

export default function NotFound() {
  return (
    <div>
      <h1>404 Not Found</h1>
      <img src={vyper} alt="vyper" width="400" />
      <Link to="/" style={{ display: "block", color: "#4fbcff" }}>Go home</Link>
    </div>
  );
}
