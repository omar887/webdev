// search_endpoints.js
// Mounted by app.js at / (matches origin/main route style: /search, /search/suggest).
// Response/error shapes follow the resource endpoints: { error: "..." } on failure.

const express = require("express");
const {
  searchPosts,
  suggest,
  rankerName,
  SearchInputError,
} = require("../Database_scripts/search_scripts");

const router = express.Router();

// Returns 503 early if DATABASE_URL is not configured in the server environment.
function requireDatabase(res) {
  if (!process.env.DATABASE_URL) {
    res.status(503).json({ error: "Search is not configured (DATABASE_URL is missing)" });
    return false;
  }
  return true;
}

// Runs lexical or hybrid search across posts, communities, users, and comments.
router.get("/search", async (req, res) => {
  if (!requireDatabase(res)) return;

  try {
    const payload = await searchPosts({
      q: req.query.q,
      type: req.query.type,
      sort: req.query.sort,
      t: req.query.t,
      community: req.query.community,
      author: req.query.author,
      nsfw: req.query.nsfw,
      mode: req.query.mode,
      limit: req.query.limit === undefined ? undefined : Number(req.query.limit),
      cursor: req.query.cursor ? String(req.query.cursor) : undefined,
    });
    res.json({
      ...payload,
      ranker: payload.ranker || rankerName(),
      mode: payload.mode || "lexical",
    });
  } catch (err) {
    if (err instanceof SearchInputError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error("[search]", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// Returns prefix/trigram autocomplete suggestions across communities, users, and post titles.
router.get("/search/suggest", async (req, res) => {
  if (!requireDatabase(res)) return;

  try {
    const results = await suggest(
      req.query.q,
      req.query.limit === undefined ? undefined : Number(req.query.limit)
    );
    res.json({ query: String(req.query.q ?? ""), results });
  } catch (err) {
    if (err instanceof SearchInputError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error("[search:suggest]", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

module.exports = router;
