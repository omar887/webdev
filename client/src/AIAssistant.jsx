import { useEffect, useRef, useState } from "react";
import api from "./api/axios";
import "./AIAssistant.css";

export default function AIAssistant() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const conversation = useRef(null);

  useEffect(() => {
    if (open) {
      conversation.current.scrollTop = conversation.current.scrollHeight;
    }
  }, [open, history, error]);

  async function sendMessage(event) {
    event.preventDefault();
    const text = message.trim();
    if (!text || loading) return;

    setLoading(true);
    setError("");
    setMessage("");
    setHistory([...history, { role: "user", content: text }]);
    try {
      const { data } = await api.post("/api/ai/chat", {
        message: text,
        history: history.slice(-6),
      });
      setHistory(previous => [...previous, { role: "assistant", content: data.answer }]);
    } catch (err) {
      setMessage(text);
      setHistory(history);
      setError(err.response?.status === 401
        ? "Log in to use the AI Assistant."
        : "Could not get an answer. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="guide-launcher" onClick={() => setOpen(true)}>
        <span aria-hidden="true">✦</span> AI Assistant
      </button>
    );
  }

  return (
    <section className="guide-panel" aria-label="AI Assistant">
      <header>
        <div>
          <h2>AI Assistant</h2>
          <p>Your guide to Tidder</p>
        </div>
        <button type="button" className="footer-button" onClick={() => setOpen(false)}>Close</button>
      </header>
      <div className="guide-messages" role="log" ref={conversation}>
        <p>Hi! Ask me how to create a post, join a community, or find out how Hot is ranked.</p>
        {history.map((turn, index) => (
          <p key={index} className={turn.role === "user" ? "guide-question" : ""}>
            {turn.content}
          </p>
        ))}
        {loading && <p role="status">Thinking...</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <form onSubmit={sendMessage}>
        <input
          autoFocus
          aria-label="Message AI Assistant"
          placeholder="Ask about Tidder..."
          maxLength={2000}
          value={message}
          onChange={event => setMessage(event.target.value)}
          readOnly={loading}
        />
        <button disabled={loading || !message.trim()}>Send</button>
      </form>
    </section>
  );
}
