const kafka = require("../client")
const pool = require("../../Database_scripts/pool")
const { getIO } = require("../../Socket/socket")
const { COMMENT_CREATED, MESSAGE_SENT } = require("../topics")

const commentConsumer = kafka.consumer({ groupId: "comment-notifications", sessionTimeout: 10000 })
const messageConsumer = kafka.consumer({ groupId: "message-notifications", sessionTimeout: 10000 })

async function handleCommentCreated(comment) {
    // reply to a comment -> notify that comment's author AND the post's author
    // top-level comment  -> notify the post's author
    const recipients = []
    if (comment.parentId) {
        const r = await pool.query("SELECT user_id FROM comments WHERE id = $1", [comment.parentId])
        recipients.push({ userId: r.rows[0]?.user_id, type: "comment_reply" })
    }
    const p = await pool.query("SELECT user_id FROM posts WHERE id = $1", [comment.postId])
    recipients.push({ userId: p.rows[0]?.user_id, type: "post_reply" })

    // skip the commenter
    // add all notified people to a set such that people dont get notified twice
    const notified = new Set([String(comment.authorId)])
    for (const { userId, type } of recipients) {
        if (!userId || notified.has(String(userId))) continue
        notified.add(String(userId))
        await notify(userId, type, comment)
    }
}

async function notify(recipient, type, comment) {
    // insert unless this exact notification already exists (Kafka can deliver twice)
    const existing = await pool.query(
        "SELECT 1 FROM notifications WHERE recipient_id = $1 AND type = $2 AND comment_id = $3",
        [recipient, type, comment.commentId]
    )
    if (existing.rowCount > 0) return // already handled this comment before

    const { rows } = await pool.query(
        `INSERT INTO notifications (recipient_id, actor_id, type, post_id, comment_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [recipient, comment.authorId, type, comment.postId, comment.commentId]
    )

    // push it live if they're online; if not, it's saved for later
    getIO()?.to("user:" + recipient).emit("notification", rows[0])
}

async function handleMessageSent(msg) {
    const existing = await pool.query(
        "SELECT 1 FROM notifications WHERE recipient_id = $1 AND type = 'message' AND message_id = $2",
        [msg.receiverId, msg.messageId]
    )
    if (existing.rowCount > 0) return

    const grouped = await pool.query(
        `UPDATE notifications SET created_at = now(), message_id = $3
         WHERE recipient_id = $1 AND actor_id = $2 AND type = 'message' AND is_read = false`,
        [msg.receiverId, msg.senderId, msg.messageId]
    )
    if (grouped.rowCount > 0) return

    const { rows } = await pool.query(
        `INSERT INTO notifications (recipient_id, actor_id, type, message_id)
         VALUES ($1, $2, 'message', $3)
         RETURNING *`,
        [msg.receiverId, msg.senderId, msg.messageId]
    )

    getIO()?.to("user:" + msg.receiverId).emit("notification", rows[0])
}

function parse(message) {
    try {
        return JSON.parse(message.value.toString())
    } catch {
        console.error("Skipping message that isn't JSON:", message.value.toString())
        return null
    }
}

async function startNotificationsConsumer() {
    await commentConsumer.connect()
    await commentConsumer.subscribe({ topic: COMMENT_CREATED, fromBeginning: false })
    await commentConsumer.run({
        eachMessage: async ({ message }) => {
            const event = parse(message)
            if (event) await handleCommentCreated(event)
        },
    })

    await messageConsumer.connect()
    await messageConsumer.subscribe({ topic: MESSAGE_SENT, fromBeginning: false })
    await messageConsumer.run({
        eachMessage: async ({ message }) => {
            const event = parse(message)
            if (event) await handleMessageSent(event)
        },
    })

    console.log("Notifications consumer running")
}

for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, async () => {
        await commentConsumer.disconnect().catch(() => {})
        await messageConsumer.disconnect().catch(() => {})
        process.exit(0)
    })
}

module.exports = { startNotificationsConsumer }