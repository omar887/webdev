const pool = require("./pool")

async function getVisiblePost(postId, userId) {
    const { rows } = await pool.query(
        `SELECT p.title, p.body FROM posts p
         JOIN community c ON c.id = p.community_id
         WHERE p.id = $1 AND (c.visibility <> 'private' OR c.creator = $2
             OR EXISTS (SELECT 1 FROM community_members m
                        WHERE m.community_id = c.id AND m.user_id = $2))`, [postId, userId]
    )
    return rows[0]
}

async function getDiscussion(postId) {
    const { rows } = await pool.query(
        `SELECT id, parent_id, LEFT(body, 1000) AS body, length(body) > 1000 AS partial
         FROM comments WHERE post_id = $1 AND deleted_at IS NULL
         ORDER BY created_at, id LIMIT 41`, [postId]
    )
    const comments = rows.slice(0, 40)
    return { comments, partial: rows.length > 40 || comments.some(comment => comment.partial) }
}

module.exports = { getVisiblePost, getDiscussion }
