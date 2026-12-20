import { useSearchParams } from "react-router-dom";

export default function Search() {
  const [params] = useSearchParams();
  return <h2>Results for: {params.get("q")}</h2>;
}