// app.js — entry point referenced by server/package.json ("main" / "dev" / "start").
// Keeps the conventions already in the repo: CommonJS, dotenv, cookie auth, CORS with credentials.

const path = require("path");
const dotenv = require("dotenv");
const express = require("express");
const cookieParser = require("cookie-parser");
const cors = require("cors");

dotenv.config({ path: path.join(__dirname, ".env") });

const searchRoutes = require("./Endpoints/search_endpoints");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5173";

app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/health", (req, res) => {
  res.json({ ok: true, searchRanker: process.env.SEARCH_RANKER || "native" });
});

app.use("/api", searchRoutes);

// The other resource routers (posts, comments, community, users) live on their own branches.
// Mount them here as they land on main, before this 404 handler.
app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err, req, res, next) => {
  console.error("[app]", err);
  res.status(500).json({ error: "Internal server error" });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`server listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
