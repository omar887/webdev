const pool = require("./pool")
//implementing the function that gets all communities
async function getAllCommunities(){
    const result = await pool.query("select * from community")
    return result.rows
};
module.exports={
    getAllCommunities
};
