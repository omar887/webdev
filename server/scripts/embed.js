// Backfills 768-dim `community_embeddings` (and optionally `post_embeddings` with
// --include-posts when the RabbitMQ embeddings worker is not running).
// Users are intentionally excluded (lexical + trigram search only).
//
//   npm run db:embed                   # communities only
//   npm run db:embed -- --include-posts

const path = require("path");
const dotenv = require("dotenv");
const { Client } = require("pg");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const {
  embedTexts,
  isEmbeddingConfigured,
  embeddingConfig,
  contentHash,
  buildDocumentText,
  toPgVector,
} = require("../Database_scripts/search_embeddings_client");

const BATCH_SIZE = 16;
const includePosts = process.argv.includes("--include-posts");

async function backfillCommunities(client, config) {
  const { rows: communities } = await client.query(
    `SELECT c.id, c.name::text AS name, c.title, c.description,
            ce.content_hash AS existing_hash,
            ce.model        AS existing_model
       FROM community c
       LEFT JOIN community_embeddings ce ON ce.community_id = c.id
      WHERE c.visibility = 'public'
      ORDER BY c.id`
  );

  const toEmbed = [];
  let skipped = 0;

  for (const c of communities) {
    const text = buildDocumentText({
      doc_type: "community",
      title: `${c.name} ${c.title || ""}`.trim(),
      body: c.description || "",
    });
    const hash = contentHash(text);
    if (c.existing_hash === hash && c.existing_model === config.model) {
      skipped += 1;
      continue;
    }
    toEmbed.push({ id: c.id, text, hash });
  }

  console.log(
    `[embed] communities: ${communities.length} scanned, ${toEmbed.length} to embed, ${skipped} unchanged`
  );

  let embedded = 0;
  for (let i = 0; i < toEmbed.length; i += BATCH_SIZE) {
    const batch = toEmbed.slice(i, i + BATCH_SIZE);
    const vectors = await embedTexts(batch.map((item) => item.text));
    for (let j = 0; j < batch.length; j += 1) {
      const item = batch[j];
      await client.query(
        `INSERT INTO community_embeddings (community_id, model, content_hash, embedding, embedded_at)
         VALUES ($1, $2, $3, $4::vector, now())
         ON CONFLICT (community_id) DO UPDATE SET
           model        = EXCLUDED.model,
           content_hash = EXCLUDED.content_hash,
           embedding    = EXCLUDED.embedding,
           embedded_at  = now()`,
        [item.id, config.model, item.hash, toPgVector(vectors[j])]
      );
      embedded += 1;
    }
  }
  console.log(`[embed] communities done: embedded ${embedded}, skipped ${skipped}`);
}

async function backfillPosts(client) {
  const { rows: posts } = await client.query(
    `SELECT p.id, p.title, p.body, c.name::text AS community_name
       FROM posts p
       JOIN community c ON c.id = p.community_id
       LEFT JOIN post_embeddings pe ON pe.post_id = p.id
      WHERE c.visibility = 'public'
        AND pe.post_id IS NULL
      ORDER BY p.created_at DESC`
  );

  console.log(`[embed] posts (missing only): ${posts.length} to embed`);
  let embedded = 0;
  for (let i = 0; i < posts.length; i += BATCH_SIZE) {
    const batch = posts.slice(i, i + BATCH_SIZE);
    const texts = batch.map((p) =>
      buildDocumentText({ doc_type: "post", title: p.title, community_name: p.community_name, body: p.body })
    );
    const vectors = await embedTexts(texts);
    for (let j = 0; j < batch.length; j += 1) {
      await client.query(
        `INSERT INTO post_embeddings (post_id, embedding)
         VALUES ($1, $2::vector)
         ON CONFLICT (post_id) DO UPDATE SET embedding = EXCLUDED.embedding`,
        [batch[j].id, toPgVector(vectors[j])]
      );
      embedded += 1;
    }
    console.log(`[embed] posts batch ${Math.floor(i / BATCH_SIZE) + 1}: ${embedded}/${posts.length}`);
  }
}

async function main() {
  if (!isEmbeddingConfigured()) {
    console.log(
      "[embed] embeddings not configured (set GEMINI_API_KEY, or EMBEDDING_API_URL + EMBEDDING_API_KEY). Skipping."
    );
    return;
  }

  const connectionString =
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL_UNPOOLED or DATABASE_URL must be set");
  }

  const config = embeddingConfig();
  console.log(`[embed] provider=${config.provider} model=${config.model} dim=${config.dim}`);

  const client = new Client({ connectionString });
  await client.connect();
  try {
    await backfillCommunities(client, config);
    if (includePosts) {
      await backfillPosts(client);
    } else {
      console.log("[embed] skipping posts (owned by RabbitMQ worker; pass --include-posts to backfill missing posts)");
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[embed] failed:", err.message);
  process.exit(1);
});
