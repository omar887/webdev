const pool = require("./pool")

async function getById(post_id) {
    const { rows } = await pool.query(
        `SELECT p.id,u.username, u.avatar_url AS user_pfp,
                p.title, p.body, p.url AS media, p.created_at,
                p.score AS votes, p.comment_count AS comments_number,community_id,
                c.name AS community_name, c.creator AS community_creator
         FROM posts p
         JOIN users u ON u.id = p.user_id
         JOIN community c ON c.id = p.community_id
         WHERE p.id = $1`,
        [post_id]
    );
    return rows[0] ?? null;
}

async function getByIds(ids) {
    if (!ids || ids.length === 0) return [];
    const { rows } = await pool.query(
        `SELECT p.id, u.username, u.avatar_url AS user_pfp,
                p.title, p.body, p.url AS media, p.created_at,
                p.score AS votes, p.comment_count AS comments_number, p.community_id,
                c.name AS community_name, c.creator AS community_creator
         FROM posts p
         JOIN users u ON u.id = p.user_id
         JOIN community c ON c.id = p.community_id
         WHERE p.id = ANY($1::uuid[])
         ORDER BY array_position($1::uuid[], p.id)`,
        [ids]
    );
    return rows;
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

async function getPostAccess(post_id) {
    const res = await pool.query(
        `SELECT p.user_id, c.creator
         FROM posts p
         JOIN community c ON c.id = p.community_id
         WHERE p.id = $1`,
        [post_id]
    );
    return res.rows[0] || null;
}

async function deletePost(post_id) {
    const res = await pool.query(
        "DELETE FROM posts WHERE id = $1;",
        [post_id]
    );

    return res.rowCount > 0;
}

async function setHotScore(id, hot) {
  await pool.query("UPDATE posts SET hot_score = $1 WHERE id = $2", [hot, id]);
}


async function getHotScores(communityId, limit) {
  const { rows } = await pool.query(
    `SELECT id, hot_score FROM posts
     WHERE community_id = $1 AND is_pinned = false
     ORDER BY hot_score DESC LIMIT $2`,
    [communityId, limit]
  );
  return rows;
}

async function getIdsByCommunity(communityId) {
  const { rows } = await pool.query(
    "SELECT id FROM posts WHERE community_id = $1",
    [communityId]
  );
  return rows.map(r => r.id);
}

async function getBoardRows(column, communityId, limit) {
  const col = column === "hot_score" ? "p.hot_score" : "p.score"; 
  const params = [limit];
  let where = "p.is_pinned = false";

  if (communityId) {
    params.push(communityId);
    where += " AND p.community_id = $2";
  } else {
    where += " AND c.visibility = 'public'";   
  }

  const { rows } = await pool.query(
    `SELECT p.id, ${col} AS score
     FROM posts p JOIN community  c ON c.id = p.community_id
     WHERE ${where}
     ORDER BY ${col} DESC LIMIT $1`,
    params
  );
  return rows;
}
module.exports = { getById, getByIds, create, update, getOwnerId, getPostAccess, deletePost, setHotScore, getHotScores, getIdsByCommunity, getBoardRows }