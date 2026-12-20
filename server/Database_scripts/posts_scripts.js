const pool = require("./pool")

async function getById(post_id) {
    const { rows } = await pool.query(
        `SELECT u.username, u.avatar_url AS user_pfp,
                p.title, p.body, p.url AS media, p.created_at,
                p.score AS votes, p.comment_count AS comments_number
         FROM posts p
         JOIN users u ON u.id = p.user_id
         WHERE p.id = $1`,
        [post_id]
    );
    return rows[0] ?? null;
}

async function create(comm_id , user_id , title , body , image_url) {
    const res = await pool.query(
        `INSERT INTO posts (community_id, user_id, title, body, url) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [comm_id, user_id, title, body, image_url]
    );
    return res.rows[0];
}
     
async function update(post_id , { title,body, image_url })  {

    const res = await pool.query("UPDATE posts  SET title = COALESCE($1, title), body = COALESCE($2, body),url = COALESCE($3, url)  WHERE  id = $4 returning *;" , [title , body , image_url ,post_id ]);
    return res.rows[0]?? null;
    
}

async function getOwnerId(post_id) {
    const res = await pool.query(
        "SELECT user_id FROM posts WHERE id = $1",
        [post_id]
    );
    return res.rows[0]?.user_id ?? null;
}

async function deletePost(post_id) {
    const res = await pool.query(
        "DELETE FROM posts WHERE id = $1;",
        [post_id]
    );

    return res.rowCount > 0;

}
module.exports = { getById, create, update, getOwnerId, deletePost }