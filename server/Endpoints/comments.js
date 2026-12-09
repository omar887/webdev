const express = require("express")
const cors = require("cors");

const app = express()
app.use(express.json());
app.use(cors({ origin: "http://localhost:5173", credentials: true }));

require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function buildComment(row){
    const result = await pool.query('SELECT * FROM users WHERE id = $1', [row.user_id]);
    const user = result.rows[0];
    cur = {}
    cur.id = row.id
    cur.username = user.username
    cur.body = row.body
    cur.created_at = row.created_at
    cur.upvotes = row.score
    cur.parent_id = row.parent_id
    cur.currentVote = row.currentVote
    return cur;
}

app.get("/posts/:postid/comments", async (req,res) => {
    try{
        
        loggedUserId = 1
        postid = req.params.postid

        const { rows } = await pool.query(
            `
            SELECT c.*, COALESCE(v.voted, 0) AS "userVote"
            FROM comments c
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

app.post("/posts/:postid/comments", async (req,res) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const user_id = 1

        await client.query("COMMIT");
    } catch (err) {
        await client.query("ROLLBACK");
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
})

app.get("/comments/:id", async (req,res) => {
    try{

        id = req.params.id
        const { rows } = await pool.query(
            `
            SELECT c.*, COALESCE(v.voted, 0) AS "userVote"
            FROM comments c
            LEFT JOIN user_interaction_comments v
            ON v.comment_id = c.id AND v.user_id = $1
            WHERE c.id = $2;
            `, [loggedUserId, id]
        );

        const comment = rows[0]

        res.json(await buildComment(comment))

    } catch (err){
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
})

app.patch("/comments/:id", async (req,res) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const user_id = 1

        await client.query("COMMIT");
    } catch (err) {
        await client.query("ROLLBACK");
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
})

app.delete("/comments/:id", async (req,res) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const user_id = 1

        await client.query("COMMIT");
    } catch (err) {
        await client.query("ROLLBACK");
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
})

app.post("/comments/:id/vote", async (req,res) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const user_id = 1
        const comment_id = req.params.id
        const { voted } = req.body;
        
        if (voted === 0){
            await client.query(
                `DELETE FROM user_interaction_comments WHERE user_id = $1 AND comment_id = $2`,
                [user_id, comment_id]
            );
        }
        else{
            await client.query(
                `
                INSERT INTO user_interaction_comments (user_id, comment_id, voted)
                VALUES ($1, $2, $3)
                ON CONFLICT (user_id, comment_id)
                DO UPDATE SET voted = EXCLUDED.voted, created_at = now();
                `,
                [user_id, comment_id, voted]
            );
        }

        const { rows } = await client.query(
            `
            UPDATE comments
            SET score = (
                SELECT COALESCE(SUM(voted), 0)
                FROM user_interaction_comments
                WHERE comment_id = $1
            )
            WHERE id = $1
            RETURNING score;
            `,
            [comment_id]
        )

        res.json({
            "upvotes": rows[0].score,
            "currentVote": voted
        })

        await client.query("COMMIT");
    } catch (err) {
        await client.query("ROLLBACK");
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
})

app.listen(3000)

console.log("ts active")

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