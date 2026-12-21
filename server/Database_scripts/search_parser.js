// search_parser.js
// Pure query parsing, operator escaping, and fingerprinted keyset cursor helpers.

const crypto = require("crypto");

const MODES = Object.freeze(["lexical", "hybrid"]);

const CONTENT_TYPES = Object.freeze({
  posts: ["post"],
  comments: ["comment"],
  communities: ["community"],
  users: ["user"],
  all: ["post", "comment", "community", "user"],
});

const SORTS = Object.freeze(["relevance", "hot", "top", "new", "comments"]);

const TIMEFRAMES = Object.freeze({
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
  month: 2_592_000_000,
  year: 31_536_000_000,
  all: null,
});

const FIELD_OPERATORS = new Set([
  "subreddit", "community", "author", "user",
  "site", "domain", "self", "title", "selftext", "url",
]);

// Typed 4xx/5xx error returned directly as { error } by Express handlers.
class SearchInputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "SearchInputError";
    this.status = status;
  }
}

// Escapes %, _, and \ so ILIKE treats user input as literal text.
const escapeLike = (str) => String(str ?? "").replace(/[\\%_]/g, "\\$&");
// Escapes regex metacharacters before building domain-matching patterns.
const escapeRegex = (str) => String(str ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Strips protocol, path, port, and surrounding dots from a domain filter.
function normalizeHost(raw) {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split(/[/?#:]/)[0]
    .replace(/^\.+|\.+$/g, "");
}

// Builds a case-insensitive regex matching exact host or any subdomain.
function buildSiteRegex(raw) {
  const host = normalizeHost(raw);
  return host ? `^https?://([^/]*\\.)?${escapeRegex(host)}(/|:|$)` : null;
}

// Translates uppercase AND/OR/NOT into websearch_to_tsquery syntax while preserving quoted phrases.
function translateBooleanOperators(text) {
  const protectedPhrases = [];
  const masked = text.replace(/"[^"]*"/g, (phrase) => {
    const token = `__PHRASE_${protectedPhrases.length}__`;
    protectedPhrases.push(phrase);
    return token;
  });

  const translated = masked
    .replace(/\bNOT\s+("[^"]*"|\S+)/g, "-$1")
    .replace(/\bNOT\b/g, "")
    .replace(/\bAND\b/g, " ")
    .replace(/\bOR\b/g, " or ")
    .replace(/(^|\s)-\s+(\S+)/g, "$1-$2")
    .replace(/\s+/g, " ")
    .trim();

  return translated.replace(/__PHRASE_(\d+)__/g, (_, i) => protectedPhrases[Number(i)]);
}

// Parses raw query params, extracts Reddit-style operators, and validates limits/enums.
function parseSearchQuery(raw = {}) {
  const source = String(raw.q ?? "").slice(0, 256);
  const filters = {};

  const freeText = source
    .replace(/([a-zA-Z_]+):(?:"([^"]*)"|'([^']*)'|(\S+))/g, (match, key, dq, sq, bare) => {
      const name = key.toLowerCase();
      if (!FIELD_OPERATORS.has(name)) return match;
      const value = (dq ?? sq ?? bare ?? "").trim();
      if (!value) return " ";

      if (name === "subreddit" || name === "community") filters.community = value;
      else if (name === "author" || name === "user") filters.author = value;
      else if (name === "site" || name === "domain") filters.site = value;
      else if (name === "title") filters.title = value;
      else if (name === "selftext") filters.body = value;
      else if (name === "url") filters.url = value;
      else if (name === "self") {
        if (["true", "1", "yes"].includes(value.toLowerCase())) filters.self = true;
        else if (["false", "0", "no"].includes(value.toLowerCase())) filters.self = false;
      }
      return " ";
    });

  const text = translateBooleanOperators(freeText);

  if (raw.community) filters.community = String(raw.community).trim();
  if (raw.author) filters.author = String(raw.author).trim();
  if (raw.nsfw === "true" || raw.nsfw === true) filters.nsfw = true;
  if (raw.nsfw === "false" || raw.nsfw === false) filters.nsfw = false;

  const type = String(raw.type || "posts").toLowerCase();
  if (!Object.hasOwn(CONTENT_TYPES, type)) {
    throw new SearchInputError(`Unknown type "${type}". Use one of: ${Object.keys(CONTENT_TYPES).join(", ")}`);
  }

  const sort = String(raw.sort || "relevance").toLowerCase();
  if (!SORTS.includes(sort)) {
    throw new SearchInputError(`Unknown sort "${sort}". Use one of: ${SORTS.join(", ")}`);
  }

  const timeframe = String(raw.t || "all").toLowerCase();
  if (!Object.hasOwn(TIMEFRAMES, timeframe)) {
    throw new SearchInputError(`Unknown timeframe "${timeframe}". Use one of: ${Object.keys(TIMEFRAMES).join(", ")}`);
  }

  const mode = String(raw.mode || "lexical").toLowerCase();
  if (!MODES.includes(mode)) {
    throw new SearchInputError(`Unknown mode "${mode}". Use one of: ${MODES.join(", ")}`);
  }

  const limit = raw.limit === undefined ? 25 : Number(raw.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new SearchInputError("limit must be an integer between 1 and 50");
  }

  if (!text && Object.keys(filters).length === 0) {
    throw new SearchInputError("Query must contain search text or at least one filter");
  }

  return { raw: source, text, filters, type, sort, timeframe, mode, limit };
}

// Hashes the active query shape so a cursor cannot be reused across different queries.
function cursorFingerprint(parsed) {
  const payload = JSON.stringify({
    q: parsed.raw || "",
    type: parsed.type,
    sort: parsed.sort,
    t: parsed.timeframe,
    community: parsed.filters.community ?? null,
    author: parsed.filters.author ?? null,
    nsfw: typeof parsed.filters.nsfw === "boolean" ? parsed.filters.nsfw : null,
    mode: parsed.mode,
  });
  return crypto.createHash("sha256").update(payload, "utf8").digest("hex").slice(0, 12);
}

// Encodes sort key, composite doc key, query fingerprint, and relaxed flag as base64url.
function encodeCursor(sortKey, docId, fingerprint, relaxed = false) {
  return Buffer.from(
    JSON.stringify({ k: sortKey, i: docId, f: fingerprint, r: Boolean(relaxed) }),
    "utf8"
  ).toString("base64url");
}

// Validates base64url cursor structure and rejects malformed or mismatched fingerprints.
function decodeCursor(token, expectedFingerprint) {
  if (typeof token !== "string" || !token.trim() || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new SearchInputError("Invalid cursor", 400);
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
  } catch {
    throw new SearchInputError("Invalid cursor", 400);
  }
  if (
    !parsed ||
    typeof parsed.k !== "number" ||
    !Number.isFinite(parsed.k) ||
    typeof parsed.i !== "string" ||
    !parsed.i
  ) {
    throw new SearchInputError("Invalid cursor", 400);
  }
  if (expectedFingerprint && parsed.f !== expectedFingerprint) {
    throw new SearchInputError("Invalid cursor", 400);
  }
  return { sortKey: parsed.k, docId: parsed.i, relaxed: Boolean(parsed.r) };
}

module.exports = {
  MODES,
  CONTENT_TYPES,
  SORTS,
  TIMEFRAMES,
  SearchInputError,
  escapeLike,
  normalizeHost,
  buildSiteRegex,
  parseSearchQuery,
  cursorFingerprint,
  encodeCursor,
  decodeCursor,
};
