const express = require("express")
const verifytoken = require("../Authentication/authenticate")
const pool = require("../Database_scripts/pool")
const { publish } = require("../Kafka/producer")
const { COMMENT_CREATED } = require("../Kafka/topics")

const router = express.Router()

async function buildComment(row){
    let username = row.username;
    let avatar_url = row.avatar_url;
    if (username === undefined) {
        const result = await pool.query('SELECT * FROM users WHERE id = $1', [row.user_id]);
        const user = result.rows[0];
        username = user ? user.username : "deleted";
        avatar_url = user ? user.avatar_url : null;
    }
    const deleted = row.deleted_at != null
    const cur = {}
    cur.id = row.id
    cur.deleted = deleted
    // deleted comments stay in the list so their replies keep a parent
    cur.username = deleted ? "[deleted]" : (username || "deleted")
    cur.avatar_url = deleted ? null : avatar_url
    cur.body = deleted ? "[deleted]" : row.body
    cur.created_at = row.created_at
    cur.upvotes = row.score
    cur.parent_id = row.parent_id
    cur.currentVote = Number(row.userVote ?? 0) // trying to fix the name mismatch lol
    return cur;
}

router.get("/posts/:postid/comments", verifytoken.optional, async (req,res) => {
    try{
        
        const loggedUserId = req.user ? req.user.id : null
        const postid = req.params.postid

        const { rows } = await pool.query(
            `
            SELECT c.*, u.username, u.avatar_url, COALESCE(v.voted, 0) AS "userVote"
            FROM comments c
            LEFT JOIN users u ON u.id = c.user_id
            LEFT JOIN user_interaction_comments v
            ON v.comment_id = c.id AND v.user_id = $1
            WHERE c.post_id = $2;
            `, [loggedUserId, postid]
        );
        // console.log(rows)

        const ret = []
        for(const row of rows){
            ret.push(await buildComment(row))
        }

        res.json(ret)

    } catch (err){
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
})

router.post("/posts/:postid/comments", verifytoken, async (req,res) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const user_id = req.user.id
        const post_id = req.params.postid
        const { body, parent_id } = req.body;

        if (!body?.trim()) {
            await client.query("ROLLBACK");
            return res.status(400).json({ error: "body is required" });
        }

        if (parent_id) {
            const parent = await client.query(
                `SELECT id FROM comments WHERE id = $1 AND post_id = $2 AND deleted_at IS NULL`,
                [parent_id, post_id]
            );
            if (parent.rowCount === 0) {
                await client.query("ROLLBACK");
                return res.status(404).json({ error: "Parent comment not found" });
            }
        }

        const { rows } = await client.query(
            `
            INSERT INTO comments (post_id, user_id, parent_id, body)
            VALUES ($1, $2, $3, $4)
            RETURNING *;
            `,
            [post_id, user_id, parent_id ?? null, body]
        );

        await client.query("COMMIT");

        const comment = rows[0]
        res.status(201).json(await buildComment(comment))

        publish(COMMENT_CREATED, comment.post_id, {
            commentId: comment.id,
            postId: comment.post_id,
            parentId: comment.parent_id,
            authorId: comment.user_id,
        }).catch((err) => console.error("Kafka publish failed:", err.message))
    } catch (err) {
        await client.query("ROLLBACK");
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
})

router.get("/comments/:id", verifytoken.optional, async (req,res) => {
    try{

        const loggedUserId = req.user ? req.user.id : null
        const id = req.params.id
        const { rows } = await pool.query(
            `
            SELECT c.*, u.username, u.avatar_url, COALESCE(v.voted, 0) AS "userVote"
            FROM comments c
            LEFT JOIN users u ON u.id = c.user_id
            LEFT JOIN user_interaction_comments v
            ON v.comment_id = c.id AND v.user_id = $1
            WHERE c.id = $2;
            `, [loggedUserId, id]
        );

        const comment = rows[0]
        if (!comment) {
            return res.status(404).json({ error: "Comment not found" });
        }

        res.json(await buildComment(comment))

    } catch (err){
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
})

router.patch("/comments/:id", verifytoken, async (req,res) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const user_id = req.user.id
        const comment_id = req.params.id
        const { body } = req.body;

        if (!body?.trim()) {
            await client.query("ROLLBACK");
            return res.status(400).json({ error: "body is required" });
        }

        const existing = await client.query(
            `SELECT user_id FROM comments WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [comment_id]
        );
        if (existing.rowCount === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "Comment not found" });
        }
        if (String(existing.rows[0].user_id) !== String(user_id)) {
            await client.query("ROLLBACK");
            return res.status(403).json({ error: "You can only edit your own comments" });
        }

        const { rows } = await client.query(
            `
            WITH updated AS (
                UPDATE comments
                SET body = $1
                WHERE id = $2
                RETURNING *
            )
            SELECT u.*, COALESCE(v.voted, 0) AS "userVote"
            FROM updated u
            LEFT JOIN user_interaction_comments v
            ON v.comment_id = u.id AND v.user_id = $3;
            `,
            [body, comment_id, user_id]
        );

        await client.query("COMMIT");

        res.json(await buildComment(rows[0]))
    } catch (err) {
        await client.query("ROLLBACK");
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
})

router.delete("/comments/:id", verifytoken, async (req,res) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const user_id = req.user.id
        const comment_id = req.params.id

        const existing = await client.query(
            `SELECT c.user_id, com.creator
             FROM comments c
             JOIN posts p ON p.id = c.post_id
             JOIN community com ON com.id = p.community_id
             WHERE c.id = $1 AND c.deleted_at IS NULL FOR UPDATE OF c`,
            [comment_id]
        );
        if (existing.rowCount === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "Comment not found" });
        }
        const isOwner = String(existing.rows[0].user_id) === String(user_id);
        const isMod = String(existing.rows[0].creator) === String(user_id);
        if (!isOwner && !isMod) {
            await client.query("ROLLBACK");
            return res.status(403).json({ error: "Only the comment author or community creator can remove this comment" });
        }

        // soft delete so replies keep their parent
        await client.query(
            `UPDATE comments SET deleted_at = now() WHERE id = $1`,
            [comment_id]
        );

        await client.query("COMMIT");

        res.status(204).end()
    } catch (err) {
        await client.query("ROLLBACK");
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
})

module.exports = router

// Duplicate of POST /comments/:commentId/vote in votes_endpoints.js, which is the one in use
// app.post("/comments/:id/vote", verifytoken, async (req,res) => {
//     const client = await pool.connect();
//     try {
//         await client.query("BEGIN");
//
//         const user_id = req.user.id
//         const comment_id = req.params.id
//         const { voted } = req.body;
//         
//         if (voted === 0){
//             await client.query(
//                 `DELETE FROM user_interaction_comments WHERE user_id = $1 AND comment_id = $2`,
//                 [user_id, comment_id]
//             );
//         }
//         else{
//             await client.query(
//                 `
//                 INSERT INTO user_interaction_comments (user_id, comment_id, voted)
//                 VALUES ($1, $2, $3)
//                 ON CONFLICT (user_id, comment_id)
//                 DO UPDATE SET voted = EXCLUDED.voted, created_at = now();
//                 `,
//                 [user_id, comment_id, voted]
//             );
//         }
//
//         const { rows } = await client.query(
//             `
//             UPDATE comments
//             SET score = (
//                 SELECT COALESCE(SUM(voted), 0)
//                 FROM user_interaction_comments
//                 WHERE comment_id = $1
//             )
//             WHERE id = $1
//             RETURNING score;
//             `,
//             [comment_id]
//         )
//
//         res.json({
//             "upvotes": rows[0].score,
//             "currentVote": voted
//         })
//
//         await client.query("COMMIT");
//     } catch (err) {
//         await client.query("ROLLBACK");
//         console.error(err);
//         res.status(500).json({ error: "Internal server error" });
//     } finally {
//         client.release();
//     }
// })

// To my first dummy value... I will never forget what you did for me...
// [
// {
//     "id": 1,
//     "username": "SigmaUser",
//     "body": "sigma comment",
//     "created_at": 100,
//     "upvotes": 10
// },
// {
//     "id": 2,
//     "username": "NotSoSigmaUser",
//     "body": "mid",
//     "created_at": 200,
//     "upvotes": -100
// },
// {
//     "id": 3,
//     "username": "D1GL@Z3R",
//     "body": "YOU ARE SO RIGHT YOU ARE THE GOAT AHHHHHHHH~",
//     "created_at": 100000,
//     "upvotes": -420,
//     "parent_id": 1
// }
// ]
