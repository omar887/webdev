// embeddings.js
// Pluggable 384-dim embedding provider for hybrid/semantic search.
// Compatible with any OpenAI-style POST /embeddings endpoint (including Neon AI Gateway).

const crypto = require("crypto");

const DEFAULT_MODEL = "BAAI/bge-small-en-v1.5";
const DEFAULT_DIM = 384;
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_DOCUMENT_CHARS = 2000;

function embeddingConfig() {
  const model = (process.env.EMBEDDING_MODEL || DEFAULT_MODEL).trim();
  const explicitUrl = (process.env.EMBEDDING_API_URL || "").trim();
  const gatewayBase = (process.env.NEON_AI_GATEWAY_BASE_URL || "").trim().replace(/\/+$/, "");

  const apiUrl = explicitUrl || (gatewayBase && process.env.EMBEDDING_MODEL ? `${gatewayBase}/embeddings` : "");
  const apiKey = (process.env.EMBEDDING_API_KEY || process.env.NEON_AI_GATEWAY_TOKEN || "").trim();

  const rawDim = Number(process.env.EMBEDDING_DIM);
  const dim = Number.isInteger(rawDim) && rawDim > 0 ? rawDim : DEFAULT_DIM;

  const rawTimeout = Number(process.env.EMBEDDING_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : DEFAULT_TIMEOUT_MS;

  return { apiUrl, apiKey, model, dim, timeoutMs };
}

function isEmbeddingConfigured() {
  const { apiUrl, apiKey } = embeddingConfig();
  return Boolean(apiUrl && apiKey);
}

function contentHash(text) {
  return crypto.createHash("sha256").update(String(text ?? ""), "utf8").digest("hex");
}

function buildDocumentText(row = {}) {
  const parts = [];
  if (row.title) parts.push(String(row.title).trim());
  if (row.community_name) parts.push(`r/${String(row.community_name).trim()}`);
  if (row.body) parts.push(String(row.body).trim());
  return parts.filter(Boolean).join("\n").slice(0, MAX_DOCUMENT_CHARS);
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
  return vec;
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

async function embedTexts(texts) {
  if (!Array.isArray(texts)) {
    throw new Error("embedTexts expects an array of strings");
  }
  if (texts.length === 0) return [];

  const { apiUrl, apiKey, model, dim, timeoutMs } = embeddingConfig();
  if (!apiUrl || !apiKey) {
    throw new Error("Embedding provider is not configured (EMBEDDING_API_URL / EMBEDDING_API_KEY missing)");
  }

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      input: texts.map((t) => String(t ?? "")),
    }),
    signal: AbortSignal.timeout(timeoutMs),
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
  return sorted.map((item) => validateVector(item.embedding, dim));
}

async function embedQuery(text) {
  const [vec] = await embedTexts([String(text ?? "")]);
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
