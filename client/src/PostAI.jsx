import { useState } from "react";
import api from "./api/axios";

export default function PostAI({ postId }) {
  const [panel, setPanel] = useState("");
  const [summary, setSummary] = useState("");
  const [history, setHistory] = useState([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const base = `/api/ai/posts/${postId}`;

  async function summarize(action) {
    setPanel(action);
    setSummary("");
    setError("");
    setLoading(true);
    try {
      const { data } = await api.post(`${base}/${action}`);
      setSummary(data.summary);
    } catch {
      setError("Could not generate the summary. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function ask(event) {
    event.preventDefault();
    const text = question.trim();
    if (!text || loading) return;
    setLoading(true);
    setError("");
    try {
      const { data } = await api.post(`${base}/ask`, {
        question: text,
        history: history.slice(-6),
      });
      setHistory([...history,
        { role: "user", content: text },
        { role: "assistant", content: data.answer },
      ]);
      setQuestion("");
    } catch {
      setError("Could not get an answer. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="Post AI">
      <div className="ai-actions">
        <button className="footer-button" disabled={loading} onClick={() => summarize("summarize")}>
          Summarize Post
        </button>
        <button className="footer-button" disabled={loading} onClick={() => summarize("summarize-comments")}>
          Summarize Comments
        </button>
        <button className="footer-button" disabled={loading} onClick={() => {
          setError("");
          setPanel("ask");
        }}>Ask AI</button>
      </div>
      {panel && (
        <div className="ai-panel">
          <div className="ai-heading">
            {panel === "ask" && <h3>Ask AI about this post</h3>}
            {panel === "summarize" && <h3>Post summary</h3>}
            {panel === "summarize-comments" && <h3>Discussion summary</h3>}
            <button className="footer-button" onClick={() => setPanel("")}>Close</button>
          </div>
          {panel === "ask" ? (
            <>
              <div role="log">
                {history.map((turn, index) => (
                  <p key={index}><strong>{turn.role === "user" ? "You" : "AI"} </strong>{turn.content}</p>
                ))}
              </div>
              <form onSubmit={ask}>
                <input
                  aria-label="Your question"
                  placeholder="Ask about this post or its comments..."
                  value={question}
                  onChange={event => setQuestion(event.target.value)}
                  maxLength={2000}
                  disabled={loading}
                />
                <button disabled={loading || !question.trim()}>Send</button>
              </form>
            </>
          ) : <p>{summary}</p>}
          {loading && <p role="status">{panel === "ask" ? "Thinking..." : "Summarizing..."}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </section>
  );
}
