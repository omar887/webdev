const pool = require("./pool")
//implementing the function that gets all communities
async function getAllCommunities(){
    const result = await pool.query("select * from community")
    return result.rows
};

async function getCommunityById(id) {
    const result = await pool.query(
        "SELECT * FROM community WHERE id = $1",
        [id]
    );

    return result.rows[0];
};

async function getCommunityPosts(id) {
const reulst = await pool.query("select * from posts where community_id =$1",[id])
const posts = reulst.rows
return posts
}
module.exports={
    getAllCommunities,
    getCommunityById,
    getCommunityPosts
};