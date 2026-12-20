const dotenv = require("dotenv");
const { Pool } = require("pg");

dotenv.config();

// Matches server/db.ts on the authentication branch. Reads use DATABASE_URL (pooled);
// migrations and reindex runs use DATABASE_URL_UNPOOLED where it is set.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PGPOOL_MAX || 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on("error", (err) => {
  console.error("[db] idle client error", err);
});

module.exports = { pool };
