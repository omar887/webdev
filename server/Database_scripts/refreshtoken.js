const pool  = require("./pool")

async function savedbrefresh(user_id,token_hash) {
    const result = await pool.query('insert into refresh_tokens (user_id,token_hash) values ($1,$2) returning *',[user_id,token_hash])
    return result.rows[0]
}
async function findrefreshtoken(token_hash) {
    const result = await pool.query('select * from refresh_tokens where token_hash = $1',[token_hash])
    return result.rows[0]
}
async function deleterefreshtoken(token_hash) {
    const result = await pool.query('delete from refresh_tokens where token_hash = $1 returning *',[token_hash])
    return result.rows[0]
}

module.exports = {
    savedbrefresh,
    findrefreshtoken,
    deleterefreshtoken
}