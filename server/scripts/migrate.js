// Applies server/Database_scripts/migrations/*.sql in filename order.
// DDL uses the direct (unpooled) connection, per the project rule.
//
//   npm run db:migrate                 # 0001, 0002
//   npm run db:migrate -- --optional   # also 0003_search_bm25.optional.sql

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const { Client } = require("pg");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const includeOptional = process.argv.includes("--optional");
const migrationsDir = path.join(__dirname, "..", "Database_scripts", "migrations");

async function main() {
  const connectionString =
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL_UNPOOLED or DATABASE_URL must be set");
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .filter((file) => includeOptional || !file.includes(".optional."))
    .sort();

  if (files.length === 0) throw new Error(`No migrations found in ${migrationsDir}`);

  const client = new Client({ connectionString });
  await client.connect();

  try {
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      const started = Date.now();
      await client.query(sql);
      console.log(`[migrate] ${file} (${Date.now() - started} ms)`);
    }

    const { rows } = await client.query(
      "SELECT count(*)::int AS documents FROM search_documents"
    );
    console.log(`[migrate] search_documents rows: ${rows[0].documents}`);
    console.log("[migrate] done. Run `npm run db:reindex` if data already existed.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[migrate] failed:", err.message);
  process.exit(1);
});
