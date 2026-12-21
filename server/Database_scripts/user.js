const pool  = require("./pool")
async function createuser(username,email,password_hash){
    const result = await pool.query('Insert into users (username,email,password_hash) Values ($1,$2,$3) returning *',[username,email,password_hash])
    return result.rows[0]
}
async function finduserbyemail(email){
    const result = await pool.query('select * from users where email = $1',[email])
    return result.rows[0]
}
async function finduserbyid(id) {
    const results=await pool.query('select * from users where id = $1',[id])
    return results.rows[0]
}
async function findmebyid(id) {
    const results = await pool.query(
        'select id, username, email, karma, avatar_url, created_at, isadmin from users where id = $1',
        [id]
    )
    return results.rows[0]
}
async function finduserbyusername(username) {
    const result = await pool.query('SELECT * FROM users WHERE username = $1',[username])
    return result.rows[0]
}
async function updateusername(id,username) {
    const result = await pool.query('update users set username = $2 where id = $1 returning *',[id,username])
    return result.rows[0]
}
async function updateavatar(id,avatar_url) {
    const result = await pool.query('update users set avatar_url = $2 where id = $1 returning *',[id,avatar_url])
    return result.rows[0]
}
async function updatebanner(id,banner_url) {
    const result = await pool.query('update users set banner_url = $2 where id = $1 returning *',[id,banner_url])
    return result.rows[0]
}
async function getpostsbyauthor(user_id) {
    const result = await pool.query('select * from posts where user_id = $1 order by created_at desc',[user_id])
    return result.rows
}
async function getcommentsbyauthor(user_id) {
    const result = await pool.query('select * from comments where user_id = $1 order by created_at desc',[user_id])
    return result.rows
}
async function getjoinedcommunities(user_id) {
    const result = await pool.query('select c.* from community_members m join community c on c.id = m.community_id where m.user_id = $1 order by c.name',[user_id])
    return result.rows
}
module.exports = {
    createuser,
    finduserbyemail,
    finduserbyid,
    findmebyid,
    finduserbyusername,
    updateusername,
    updateavatar,
    updatebanner,
    getpostsbyauthor,
    getcommentsbyauthor,
    getjoinedcommunities
}