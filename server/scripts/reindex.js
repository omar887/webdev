// Rebuilds the derived search index from posts/comments/community.
// Uses the direct connection because it writes in bulk.

const path = require("path");
const dotenv = require("dotenv");
const { Client } = require("pg");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

async function main() {
  const connectionString =
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL_UNPOOLED or DATABASE_URL must be set");
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    const started = Date.now();
    const { rows } = await client.query("SELECT search_reindex() AS documents");
    console.log(`[reindex] ${rows[0].documents} documents (${Date.now() - started} ms)`);

    const { rows: breakdown } = await client.query(
      `SELECT doc_type, count(*)::int AS count
         FROM search_documents
        GROUP BY doc_type
        ORDER BY doc_type`
    );
    for (const row of breakdown) {
      console.log(`[reindex]   ${row.doc_type}: ${row.count}`);
    }

    await client.query("VACUUM (ANALYZE) search_documents");
    console.log("[reindex] VACUUM ANALYZE done (refreshes BM25 statistics if 0003 was applied)");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[reindex] failed:", err.message);
  process.exit(1);
});
