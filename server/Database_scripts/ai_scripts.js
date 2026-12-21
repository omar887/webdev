const pool = require("./pool");
async function getVisiblePost(id, userId) {
    const result = await pool.query(
        `SELECT posts.title, posts.body FROM posts
         JOIN community ON posts.community_id = community.id
         WHERE posts.id = $1
         AND (community.visibility <> 'private' OR community.creator = $2
              OR community.id IN (SELECT community_id FROM community_members WHERE user_id = $2))`,
        [id, userId]
    );
    const post = result.rows[0];
    if (!post) {
        return null;
    }

    const title = (post.title || "").trim();
    const body = (post.body || "").trim();
    return {
        title: title.slice(0, 500),
        body: body.slice(0, 12000),
        partial: title.length > 500 || body.length > 12000
    };
}

async function getDiscussion(postId) {
    const result = await pool.query(
        `SELECT id, parent_id, LEFT(body, 1000) AS body, length(body) > 1000 AS partial
         FROM comments WHERE post_id = $1 AND deleted_at IS NULL
         ORDER BY created_at, id LIMIT 41`,
        [postId]
    );
    const comments = result.rows.slice(0, 40);
    const partial = result.rows.length > 40 || comments.some(comment => comment.partial);
    return { comments, partial };
}

module.exports = {
    getVisiblePost,
    getDiscussion
};
