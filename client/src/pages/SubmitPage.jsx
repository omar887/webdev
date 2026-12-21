import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../api/axios";
import readImage from "../api/readImage";

export default function SubmitPage() {
  const [communities, setCommunities] = useState([]);
  const [form, setForm] = useState({ comm_id: "", title: "", body: "", image_url: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const navigate = useNavigate();

  useEffect(() => {
    api.get("/communities").then((res) => setCommunities(res.data.communities));
  }, []);

  async function pickImage(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError("");
    try {
      const image_url = await readImage(file, 1000);
      setForm((f) => ({ ...f, image_url }));
    } catch (err) {
      setError(err.message || "Could not read image.");
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError("");
    try {
      const res = await api.post("/posts", { ...form, image_url: form.image_url || null });
      navigate(`/posts/${res.data.id}/comments`);
    } catch (err) {
      submittingRef.current = false;
      setSubmitting(false);
      setError(err.response?.data?.error || "Could not create post.");
    }
  }

  return (
    <div className="feed">
      <div className="comm-header">
        <h1>Create Post</h1>
      </div>

      <form className="comm-create-form" onSubmit={handleSubmit}>
        <select
          required
          value={form.comm_id}
          onChange={(e) => setForm((f) => ({ ...f, comm_id: e.target.value }))}
        >
          <option value="">Choose a community</option>
          {communities.map((c) => (
            <option key={c.id} value={c.id}>r/{c.name}</option>
          ))}
        </select>
        <input
          required
          placeholder="Title"
          value={form.title}
          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
        />
        <textarea
          rows={5}
          placeholder="Body"
          value={form.body}
          onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
        />
        <input type="file" accept="image/*" onChange={pickImage} />
        {form.image_url && <img className="media" src={form.image_url} alt="Preview" />}
        <button type="submit" className="feed-more" disabled={submitting}>
          {submitting ? "Posting..." : "Post"}
        </button>
      </form>

      {error && <p className="feed-msg">{error}</p>}
    </div>
  );
}
