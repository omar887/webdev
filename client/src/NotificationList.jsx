import { useEffect, useState } from "react";
import api from "./api/axios";
import Notification from "./Notification";
import "./Notifications.css";

function NotificationList({ onClose, onRead, onReadAll }) {
    const [notifications, setNotifications] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [showRead, setShowRead] = useState(false);

    const readCount = notifications.filter((n) => n.is_read).length;
    const visible = showRead ? notifications : notifications.filter((n) => !n.is_read);

    useEffect(() => {
        api.get("/notifications")
            .then((r) => setNotifications(r.data.notifications))
            .catch(() => setError("Could not load notifications."))
            .finally(() => setLoading(false));
    }, []);

    function handleClick(n) {
        if (!n.is_read) {
            api.post(`/notifications/${n.id}/read`).catch(() => {});
            onRead();
        }
        onClose();
    }

    function markAllRead() {
        api.post("/notifications/read").catch(() => {});
        setNotifications((list) => list.map((n) => ({ ...n, is_read: true })));
        onReadAll();
    }

    return (
        <div className="notification-list">
            <div className="notification-header">
                <h2>Notifications</h2>
                <button type="button" onClick={markAllRead}>Mark all as read</button>
            </div>
            {loading && <p className="notification-empty">Loading...</p>}
            {error && <p className="notification-empty">{error}</p>}
            {!loading && !error && visible.length === 0 && (
                <p className="notification-empty">No new notifications.</p>
            )}
            {visible.map((n) => (
                <Notification key={n.id} notification={n} onClick={() => handleClick(n)} />
            ))}
            {readCount > 0 && (
                <button type="button" className="notification-toggle" onClick={() => setShowRead((s) => !s)}>
                    {showRead ? "Hide read" : `Show read (${readCount})`}
                </button>
            )}
        </div>
    );
}

export default NotificationList;
