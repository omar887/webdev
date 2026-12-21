const pool = require('./pool')
async function gettext(postid) {
    const results = await pool.query('select id,title,body from posts where id = $1',[postid])
    return results.rows[0]
}
async function saveembedding(postid, values) {
    await pool.query(
        'insert into post_embeddings values ($1, $2) on conflict (post_id) do update set embedding = $2',
        [postid, '[' + values + ']']
    )
}
async function getsimilarposts(postid, limit) {
    const result = await pool.query(
        `select p.* from post_embeddings e join post_embeddings target on target.post_id = $1 
        join posts p on p.id = e.post_id where e.post_id != $1 order by e.embedding <=> target.embedding limit $2`,
        [postid, limit]
    )
    return result.rows
}
async function searchpostsbyvector(vector, limit) {
    const vec = '[' + vector.join(',') + ']'
    const result = await pool.query(
        `select p.* from post_embeddings e join posts p on p.id = e.post_id order by e.embedding <=> $1 limit $2`,
        [vec, limit]
    )
    return result.rows
}
async function getforyouposts(userid, limit = 15) {
    const result = await pool.query(
        `select p.id, u.username, u.avatar_url AS user_pfp,
                p.title, p.body, p.url AS media, p.created_at,
                p.score AS votes, p.comment_count AS comments_number,
                c.name AS community_name
        from post_embeddings e
        join posts p on p.id = e.post_id
        join users u on u.id = p.user_id
        join community c on c.id = p.community_id
        where e.post_id not in (select post_id from user_interaction_posts where user_id = $1) 
        order by e.embedding <=> (select avg(e2.embedding) from user_interaction_posts u 
        join post_embeddings e2 on e2.post_id = u.post_id where u.user_id = $1 and u.voted = 1) limit $2`,
        [userid, limit]
    )
    return result.rows
}
module.exports = {saveembedding, gettext, getsimilarposts, searchpostsbyvector, getforyouposts}