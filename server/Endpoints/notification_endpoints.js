const express = require("express")
const verifytoken = require("../Authentication/authenticate")
const pool = require("../Database_scripts/pool")

const router = express.Router()

router.get("/notifications", verifytoken, async (req, res) => {
    const { rows } = await pool.query(
        `SELECT n.*, u.username AS actor_username,
                (SELECT count(*)::int FROM chats_with c
                 WHERE n.type = 'message' AND c.sender_id = n.actor_id
                   AND c.receiver_id = n.recipient_id
                   AND c.message_id <= n.message_id
                   AND c.message_id > COALESCE((
                       SELECT max(p.message_id) FROM notifications p
                       WHERE p.type = 'message' AND p.recipient_id = n.recipient_id
                         AND p.actor_id = n.actor_id AND p.message_id < n.message_id), 0)
                ) AS message_count
         FROM notifications n
         LEFT JOIN users u ON u.id = n.actor_id
         WHERE n.recipient_id = $1
         ORDER BY n.created_at DESC
         LIMIT 50`,
        [req.user.id]
    )
    res.json({ notifications: rows })
})

router.post("/notifications/read", verifytoken, async (req, res) => {
    await pool.query(
        "UPDATE notifications SET is_read = true WHERE recipient_id = $1 AND is_read = false",
        [req.user.id]
    )
    res.json({ ok: true })
})

router.post("/notifications/:id/read", verifytoken, async (req, res) => {
    if (!/^[1-9]\d*$/.test(req.params.id)) {
        return res.status(400).json({ error: "invalid id" })
    }
    await pool.query(
        "UPDATE notifications SET is_read = true WHERE id = $1 AND recipient_id = $2",
        [req.params.id, req.user.id]
    )
    res.json({ ok: true })
})

module.exports = router
