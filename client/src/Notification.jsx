import { Link } from "react-router-dom";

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
            <span className="notification-time">{new Date(notification.created_at).toLocaleString()}</span>
        </Link>
    );
}

export default Notification;
