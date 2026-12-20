// Applies server/Database_scripts/migrations/*.sql in filename order.
// DDL uses the direct (unpooled) connection, per the project rule.
//
//   npm run db:migrate                   # skips 0001_base.sql if core tables exist
//   npm run db:migrate -- --optional     # also *.optional.sql
//   npm run db:migrate -- --require-vector # fail if pgvector is unavailable for 0005

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const { Client } = require("pg");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const includeOptional = process.argv.includes("--optional");
const requireVector = process.argv.includes("--require-vector");
const migrationsDir = path.join(__dirname, "..", "Database_scripts", "migrations");
const CORE_TABLES = ["users", "community", "posts", "comments"];

async function hasExistingCoreSchema(client) {
  const { rows } = await client.query(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = ANY($1::text[])`,
    [CORE_TABLES]
  );
  const found = new Set(rows.map((r) => r.table_name));
  return CORE_TABLES.every((name) => found.has(name));
}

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
    const existingSchema = await hasExistingCoreSchema(client);

    for (const file of files) {
      if (file === "0001_base.sql" && existingSchema) {
        console.log("[migrate] skipping 0001_base.sql (existing schema detected)");
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      const started = Date.now();
      try {
        await client.query(sql);
        console.log(`[migrate] ${file} (${Date.now() - started} ms)`);
      } catch (err) {
        const isVectorUnavailable =
          file === "0005_search_embeddings.sql" &&
          (err.code === "0A000" || err.code === "58P01");
        if (isVectorUnavailable && !requireVector) {
          console.warn(
            `[migrate] warning: skipping ${file} because pgvector extension is unavailable (${err.code}: ${err.message})`
          );
          continue;
        }
        throw err;
      }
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
