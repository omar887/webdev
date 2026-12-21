import { useEffect, useState } from "react";
import api from "./api/axios";
import Notification from "./Notification";
import "./Notifications.css";

function NotificationList({ onClose }) {
    const [notifications, setNotifications] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        api.get("/notifications")
            .then((r) => {
                setNotifications(r.data.notifications);
                return api.post("/notifications/read");
            })
            .catch(() => setError("Could not load notifications."))
            .finally(() => setLoading(false));
    }, []);

    return (
        <div className="notification-list">
            <h2>Notifications</h2>
            {loading && <p className="notification-empty">Loading...</p>}
            {error && <p className="notification-empty">{error}</p>}
            {!loading && !error && notifications.length === 0 && (
                <p className="notification-empty">No notifications yet.</p>
            )}
            {notifications.map((n) => (
                <Notification key={n.id} notification={n} onClick={onClose} />
            ))}
        </div>
    );
}

export default NotificationList;
