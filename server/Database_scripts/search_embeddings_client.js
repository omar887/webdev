// search_embeddings_client.js
// Pluggable 768-dim embedding client for hybrid search (posts + communities).
// Named distinctly from `embeddings.js` to avoid colliding with origin/rabbitmq.
//
// Defaults to Google `gemini-embedding-001` (768-dim, L2-normalized) when
// GEMINI_API_KEY is set — matching the teammate's `post_embeddings` table.
// Also supports any OpenAI-compatible POST /embeddings endpoint via EMBEDDING_API_URL.

const crypto = require("crypto");

const DEFAULT_GEMINI_MODEL = "gemini-embedding-001";
const DEFAULT_DIM = 768;
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_DOCUMENT_CHARS = 2000;

function embeddingConfig() {
  const rawDim = Number(process.env.EMBEDDING_DIM);
  const dim = Number.isInteger(rawDim) && rawDim > 0 ? rawDim : DEFAULT_DIM;

  const rawTimeout = Number(process.env.EMBEDDING_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : DEFAULT_TIMEOUT_MS;

  const explicitUrl = (process.env.EMBEDDING_API_URL || "").trim();
  const gatewayBase = (process.env.NEON_AI_GATEWAY_BASE_URL || "").trim().replace(/\/+$/, "");
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  const apiKey = (process.env.EMBEDDING_API_KEY || process.env.NEON_AI_GATEWAY_TOKEN || "").trim();

  if (explicitUrl || (gatewayBase && process.env.EMBEDDING_MODEL)) {
    const apiUrl = explicitUrl || `${gatewayBase}/embeddings`;
    const model = (process.env.EMBEDDING_MODEL || DEFAULT_GEMINI_MODEL).trim();
    return { provider: "openai", apiUrl, apiKey, model, dim, timeoutMs };
  }

  const model = (process.env.EMBEDDING_MODEL || DEFAULT_GEMINI_MODEL).trim();
  return { provider: "gemini", apiUrl: "", apiKey: geminiKey, model, dim, timeoutMs };
}

function isEmbeddingConfigured() {
  const cfg = embeddingConfig();
  if (cfg.provider === "openai") return Boolean(cfg.apiUrl && cfg.apiKey);
  return Boolean(cfg.apiKey);
}

function contentHash(text) {
  return crypto.createHash("sha256").update(String(text ?? ""), "utf8").digest("hex");
}

function buildDocumentText(row = {}) {
  const parts = [];
  if (row.title) parts.push(String(row.title).trim());
  if (row.community_name && row.doc_type !== "community") {
    parts.push(`r/${String(row.community_name).trim()}`);
  }
  if (row.body) parts.push(String(row.body).trim());
  return parts.filter(Boolean).join("\n").slice(0, MAX_DOCUMENT_CHARS);
}

function normalizeVector(vec) {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) sumSq += vec[i] * vec[i];
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

function validateVector(vec, expectedDim) {
  if (!Array.isArray(vec) || vec.length !== expectedDim) {
    throw new Error(
      `Invalid embedding dimension: expected ${expectedDim}, got ${Array.isArray(vec) ? vec.length : typeof vec}`
    );
  }
  for (let i = 0; i < vec.length; i += 1) {
    if (typeof vec[i] !== "number" || !Number.isFinite(vec[i])) {
      throw new Error(`Invalid embedding value at index ${i}: expected finite number`);
    }
  }
  return normalizeVector(vec);
}

function toPgVector(vec) {
  if (!Array.isArray(vec) || vec.length === 0) {
    throw new Error("Vector must be a non-empty array of finite numbers");
  }
  const formatted = new Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) {
    const n = vec[i];
    if (typeof n !== "number" || !Number.isFinite(n)) {
      throw new Error(`Vector contains non-finite value at index ${i}`);
    }
    formatted[i] = String(n);
  }
  return `[${formatted.join(",")}]`;
}

async function embedGeminiOne(text, cfg, taskType) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:embedContent?key=${encodeURIComponent(cfg.apiKey)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      content: { parts: [{ text: String(text ?? "") }] },
      taskType,
      outputDimensionality: cfg.dim,
    }),
    signal: AbortSignal.timeout(cfg.timeoutMs),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Gemini embedding API error (${response.status}): ${detail.slice(0, 200)}`);
  }

  const payload = await response.json();
  return validateVector(payload?.embedding?.values, cfg.dim);
}

async function embedTexts(texts, { taskType = "RETRIEVAL_DOCUMENT" } = {}) {
  if (!Array.isArray(texts)) {
    throw new Error("embedTexts expects an array of strings");
  }
  if (texts.length === 0) return [];

  const cfg = embeddingConfig();
  if (!isEmbeddingConfigured()) {
    throw new Error(
      "Embedding provider is not configured (set GEMINI_API_KEY or EMBEDDING_API_URL + EMBEDDING_API_KEY)"
    );
  }

  if (cfg.provider === "gemini") {
    const results = [];
    for (const text of texts) {
      results.push(await embedGeminiOne(text, cfg, taskType));
    }
    return results;
  }

  const response = await fetch(cfg.apiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      input: texts.map((t) => String(t ?? "")),
    }),
    signal: AbortSignal.timeout(cfg.timeoutMs),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Embedding API error (${response.status}): ${detail.slice(0, 200)}`);
  }

  const payload = await response.json();
  if (!payload || !Array.isArray(payload.data) || payload.data.length !== texts.length) {
    throw new Error("Embedding API returned an unexpected payload shape");
  }

  const sorted = [...payload.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return sorted.map((item) => validateVector(item.embedding, cfg.dim));
}

async function embedQuery(text) {
  const [vec] = await embedTexts([String(text ?? "")], { taskType: "RETRIEVAL_QUERY" });
  return vec;
}

module.exports = {
  embeddingConfig,
  isEmbeddingConfigured,
  contentHash,
  buildDocumentText,
  embedTexts,
  embedQuery,
  toPgVector,
};
