import { Link } from "react-router-dom";

function timeAgo(date) {
    const s = Math.floor((Date.now() - new Date(date)) / 1000);
    if (s < 60) return "now";
    if (s < 3600) return Math.floor(s / 60) + "m";
    if (s < 86400) return Math.floor(s / 3600) + "h";
    if (s < 604800) return Math.floor(s / 86400) + "d";
    return Math.floor(s / 604800) + "w";
}

function Notification({ notification, onClick }) {
    const who = "u/" + (notification.actor_username || "deleted");

    let text = "";
    let link = "/";
    if (notification.type === "post_reply") {
        text = `${who} commented on your post`;
        link = `/posts/${notification.post_id}/comments`;
    } else if (notification.type === "comment_reply") {
        text = `${who} replied to your comment`;
        link = `/posts/${notification.post_id}/comments`;
    } else if (notification.type === "mention") {
        text = `${who} mentioned you`;
        if (notification.post_id) link = `/posts/${notification.post_id}/comments`;
    } else if (notification.type === "message") {
        const count = notification.message_count;
        text = count > 1 ? `${who} sent you ${count} messages` : `${who} sent you a message`;
        link = "/chat";
    }

    return (
        <Link
            to={link}
            onClick={onClick}
            className={notification.is_read ? "notification" : "notification notification-unread"}
        >
            <span>{text}</span>
            <span className="notification-time">{timeAgo(notification.created_at)}</span>
        </Link>
    );
}

export default Notification;
