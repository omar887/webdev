// Backfills search_embeddings from search_documents.
// Computes SHA-256 content_hash of (title, community_name, body), skips unchanged docs,
// and upserts changed docs in batches.
//
//   npm run db:embed

const crypto = require("crypto");
const path = require("path");
const dotenv = require("dotenv");
const { Client } = require("pg");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const {
  embedTexts,
  isEmbeddingConfigured,
  embeddingConfig,
} = require("../Database_scripts/embeddings");

const BATCH_SIZE = 32;

function buildText(doc) {
  return [doc.title || "", doc.community_name || "", doc.body || ""].join("\n").trim();
}

function hashContent(doc) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify([doc.title || "", doc.community_name || "", doc.body || ""]))
    .digest("hex");
}

function formatVector(vec) {
  return `[${vec.join(",")}]`;
}

async function main() {
  if (!isEmbeddingConfigured()) {
    console.log(
      "[embed] embeddings not configured (set EMBEDDING_API_URL or NEON_AI_GATEWAY_BASE_URL). Skipping."
    );
    return;
  }

  const connectionString =
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL_UNPOOLED or DATABASE_URL must be set");
  }

  const config = embeddingConfig();
  const client = new Client({ connectionString });
  await client.connect();

  try {
    const { rows: docs } = await client.query(
      `SELECT d.doc_type, d.doc_id, d.title, d.community_name, d.body,
              e.content_hash AS existing_hash,
              e.model        AS existing_model
         FROM search_documents d
         LEFT JOIN search_embeddings e
           ON e.doc_type = d.doc_type AND e.doc_id = d.doc_id
        ORDER BY d.doc_type, d.doc_id`
    );

    const toEmbed = [];
    let skipped = 0;

    for (const doc of docs) {
      const contentHash = hashContent(doc);
      if (doc.existing_hash === contentHash && doc.existing_model === config.model) {
        skipped += 1;
        continue;
      }
      toEmbed.push({ ...doc, contentHash, text: buildText(doc) });
    }

    console.log(
      `[embed] ${docs.length} documents scanned: ${toEmbed.length} to embed, ${skipped} unchanged`
    );

    let embedded = 0;
    for (let i = 0; i < toEmbed.length; i += BATCH_SIZE) {
      const batch = toEmbed.slice(i, i + BATCH_SIZE);
      const vectors = await embedTexts(batch.map((item) => item.text));

      for (let j = 0; j < batch.length; j += 1) {
        const item = batch[j];
        const vec = vectors[j];
        await client.query(
          `INSERT INTO search_embeddings
             (doc_type, doc_id, model, dimensions, content_hash, embedding, embedded_at)
           VALUES ($1, $2, $3, $4, $5, $6::vector, now())
           ON CONFLICT (doc_type, doc_id) DO UPDATE SET
             model        = EXCLUDED.model,
             dimensions   = EXCLUDED.dimensions,
             content_hash = EXCLUDED.content_hash,
             embedding    = EXCLUDED.embedding,
             embedded_at  = now()`,
          [item.doc_type, item.doc_id, config.model, vec.length, item.contentHash, formatVector(vec)]
        );
        embedded += 1;
      }
      console.log(`[embed] batch ${Math.floor(i / BATCH_SIZE) + 1}: ${embedded}/${toEmbed.length}`);
    }

    console.log(`[embed] done. Embedded ${embedded}, skipped ${skipped}.`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[embed] failed:", err.message);
  process.exit(1);
});
