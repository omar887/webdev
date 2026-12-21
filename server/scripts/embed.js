// Backfills 768-dim `community_embeddings` using origin/main's shared `AI/embed.js`.
// Posts are owned by the RabbitMQ worker; pass --include-posts only to backfill missing ones.
// Users are intentionally excluded (lexical + trigram only).
//
//   npm run db:embed
//   npm run db:embed -- --include-posts

const crypto = require("crypto");
const path = require("path");
const dotenv = require("dotenv");
const { Client } = require("pg");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const MODEL = "gemini-embedding-001";
const includePosts = process.argv.includes("--include-posts");

// Content hash skips unchanged community docs when re-running db:embed.
const sha256 = (text) => crypto.createHash("sha256").update(String(text || ""), "utf8").digest("hex");
// Formats a float array as a pgvector literal string like "[0.1,0.2,...]".
const toPgVec = (vec) => `[${vec.join(",")}]`;

// Backfills community_embeddings (and missing post_embeddings with --include-posts).
async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.log("[embed] GEMINI_API_KEY not set. Skipping.");
    return;
  }

  const connectionString =
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL_UNPOOLED or DATABASE_URL must be set");
  }

  // Lazy-require so scripts without GEMINI_API_KEY never instantiate GoogleGenAI.
  const { embded, cleantext } = require("../AI/embed");
  const client = new Client({ connectionString });
  await client.connect();

  try {
    const { rows: communities } = await client.query(
      `SELECT c.id, c.name::text AS name, c.title, c.description,
              ce.content_hash AS existing_hash, ce.model AS existing_model
         FROM community c
         LEFT JOIN community_embeddings ce ON ce.community_id = c.id
        WHERE c.visibility = 'public'
        ORDER BY c.id`
    );

    let embedded = 0;
    let skipped = 0;
    for (const c of communities) {
      const text = [c.name, c.title, c.description].filter(Boolean).join("\n").slice(0, 2000);
      const hash = sha256(text);
      if (c.existing_hash === hash && c.existing_model === MODEL) {
        skipped += 1;
        continue;
      }
      const vec = await embded(text, "RETRIEVAL_DOCUMENT");
      await client.query(
        `INSERT INTO community_embeddings (community_id, model, content_hash, embedding, embedded_at)
         VALUES ($1, $2, $3, $4::vector, now())
         ON CONFLICT (community_id) DO UPDATE SET
           model = EXCLUDED.model, content_hash = EXCLUDED.content_hash,
           embedding = EXCLUDED.embedding, embedded_at = now()`,
        [c.id, MODEL, hash, toPgVec(vec)]
      );
      embedded += 1;
    }
    console.log(`[embed] communities: embedded ${embedded}, skipped ${skipped}`);

    if (includePosts) {
      const { rows: posts } = await client.query(
        `SELECT p.id, p.title, p.body
           FROM posts p
           JOIN community c ON c.id = p.community_id
           LEFT JOIN post_embeddings pe ON pe.post_id = p.id
          WHERE c.visibility = 'public' AND pe.post_id IS NULL
          ORDER BY p.created_at DESC`
      );
      for (const p of posts) {
        const vec = await embded(cleantext(p), "RETRIEVAL_DOCUMENT");
        await client.query(
          `INSERT INTO post_embeddings (post_id, embedding)
           VALUES ($1, $2::vector)
           ON CONFLICT (post_id) DO UPDATE SET embedding = EXCLUDED.embedding`,
          [p.id, toPgVec(vec)]
        );
      }
      console.log(`[embed] posts (missing only): embedded ${posts.length}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[embed] failed:", err.message);
  process.exit(1);
});
