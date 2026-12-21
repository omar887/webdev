const pool = require("./pool");
async function getAllCommunities(userId = null) {
    const result = await pool.query(
        `SELECT id, name, title, description, creator, visibility, is_nsfw, member_count, created_at, image
         FROM community
         WHERE visibility <> 'private' OR creator = $1
         OR id IN (SELECT community_id FROM community_members WHERE user_id = $1)`,
        [userId]
    );
    return result.rows;
}
async function getCommunityById(id, userId = null) {
    const result = await pool.query(
        `SELECT * FROM community WHERE id = $1
         AND (visibility <> 'private' OR creator = $2
         OR id IN (SELECT community_id FROM community_members WHERE user_id = $2))`,
        [id, userId]
    );
    return result.rows[0];
}
async function getCommunityByName(name, userId = null) {
    const result = await pool.query(
        `SELECT * FROM community WHERE lower(name) = lower($1)
         AND (visibility <> 'private' OR creator = $2
         OR id IN (SELECT community_id FROM community_members WHERE user_id = $2))`,
        [name, userId]
    );
    return result.rows[0];
}
async function getCommunityPosts(id, userId = null, postIds = null) {
    const result = await pool.query(
        `SELECT p.id, u.username, u.avatar_url AS user_pfp,
                p.title, p.body, p.url AS media, p.created_at,
                p.score AS votes, p.comment_count AS comments_number,
                c.name AS community_name
         FROM posts p
         JOIN community c ON p.community_id = c.id
         JOIN users u ON u.id = p.user_id
         WHERE c.id = $1
         AND (c.visibility <> 'private' OR c.creator = $2
              OR c.id IN (SELECT community_id FROM community_members WHERE user_id = $2))
         AND ($3::uuid[] IS NULL OR p.id = ANY($3::uuid[]))
         ORDER BY CASE WHEN $3::uuid[] IS NULL THEN 0
                       ELSE array_position($3::uuid[], p.id) END,
                  p.created_at DESC`,
        [id, userId, postIds]
    );
    return result.rows;
}
async function getCommunityMembers(id, userId = null) {
    const result = await pool.query(
        `SELECT community_members.user_id, users.username, users.avatar_url,
                community_members.role, community_members.joined_at
         FROM community_members
         JOIN users ON community_members.user_id = users.id
         JOIN community ON community_members.community_id = community.id
         WHERE community.id = $1
         AND (community.visibility <> 'private' OR community.creator = $2
         OR community.id IN (SELECT community_id FROM community_members WHERE user_id = $2))`,
        [id, userId]
    );
    return result.rows;
}

async function createCommunity(name, title, description, creator, visibility = "public", is_nsfw = false, image = null, banner_url = null) {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const result = await client.query(
            `INSERT INTO community
             (name, title, description, creator, visibility, is_nsfw, image, banner_url)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
            [name, title, description, creator, visibility, is_nsfw, image, banner_url]
        );

        const id = result.rows[0].id;
        await client.query(
        "INSERT INTO community_members (community_id, user_id, role) VALUES ($1, $2, 'admin')",[id, creator]);
        const community = await client.query(
         "SELECT * FROM community WHERE id = $1",
            [id]
        );
        await client.query("COMMIT");
        return community.rows[0];
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}

async function joinCommunity(id, userId) {
    const result = await pool.query(
        `INSERT INTO community_members (community_id, user_id)
         SELECT id, $2 FROM community
         WHERE id = $1
         AND (visibility <> 'private' OR creator = $2)
         AND NOT EXISTS (
             SELECT * FROM community_bans
             WHERE community_id = $1 AND user_id = $2
             AND (expires_at IS NULL OR expires_at > NOW())
         )
         ON CONFLICT (community_id, user_id) DO NOTHING`,
        [id, userId]
    );
    return result.rowCount;
};

async function updateCommunity(id, userId, title, description, visibility, is_nsfw, image, banner_url) {
    const result = await pool.query(
        `UPDATE community
         SET title = COALESCE($3, title),
             description = CASE WHEN $8 THEN $4 ELSE description END,
             visibility = COALESCE($5, visibility),
             is_nsfw = COALESCE($6, is_nsfw),
             image = CASE WHEN $9 THEN $7 ELSE image END,
             banner_url = CASE WHEN $11 THEN $10 ELSE banner_url END
         WHERE id = $1 AND creator = $2 RETURNING *`,
        [id, userId, title, description, visibility, is_nsfw, image,
         description !== undefined, image !== undefined, banner_url, banner_url !== undefined]
    );
    return result.rows[0];
}

async function deleteCommunity(id, userId) {
    const result = await pool.query(
        "DELETE FROM community WHERE id = $1 AND creator = $2 RETURNING id",
        [id, userId]
    );
    return result.rows[0];
}

async function leaveCommunity(id, userId) {
    const result = await pool.query(
        `DELETE FROM community_members
         WHERE community_id = $1 AND user_id = $2
         AND community_id IN (SELECT id FROM community WHERE creator <> $2)
         RETURNING *`,
        [id, userId]
    );
    return result.rows[0];
}
module.exports = {
    getAllCommunities,
    getCommunityById,
    getCommunityByName,
    getCommunityPosts,
    getCommunityMembers,
    createCommunity,
    joinCommunity,
    updateCommunity,
    deleteCommunity,
    leaveCommunity
};