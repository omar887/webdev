require("dotenv").config()
const redis = require("./Cashe/client.js")
const pool = require("./Database_scripts/pool")

async function main() {
  if (!redis.isOpen) await redis.connect()

  const hotIds = await redis.zRange("lb:posts:hot", 0, 24, { REV: true })
  const topIds = await redis.zRange("lb:posts:top:alltime", 0, 24, { REV: true })
  console.log("Redis hot board:", hotIds.length, "ids", hotIds.slice(0, 3))
  console.log("Redis all-time board:", topIds.length, "ids", topIds.slice(0, 3))

  const all = await pool.query("SELECT count(*) FROM posts")
  console.log("Posts in Postgres:", all.rows[0].count)

  const eligible = await pool.query(
    `SELECT count(*) FROM posts p JOIN community c ON c.id = p.community_id
     WHERE c.visibility = 'public' AND p.is_pinned = false`
  )
  console.log("Public, unpinned posts (what the global boards use):", eligible.rows[0].count)

  if (hotIds.length > 0) {
    const found = await pool.query("SELECT id FROM posts WHERE id = ANY($1::uuid[])", [hotIds])
    console.log("Hot ids that exist in Postgres:", found.rows.length, "of", hotIds.length)
  }
}

main()
  .catch((e) => console.log("FAIL:", e.message))
  .finally(() => process.exit())