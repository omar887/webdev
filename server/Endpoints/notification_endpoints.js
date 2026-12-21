const express = require("express")
const verifytoken = require("../Authentication/authenticate")
const pool = require("../Database_scripts/pool")

const router = express.Router()

router.get("/notifications", verifytoken, async (req, res) => {
    const { rows } = await pool.query(
        `SELECT n.*, u.username AS actor_username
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

module.exports = router
