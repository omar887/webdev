require("dotenv").config();
const http = require("http");
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const { initSocket } = require("./Socket/socket");
const authRouter = require("./Endpoints/auth");
const votesRouter = require("./Endpoints/votes_endpoints");
const chatRouter = require("./Endpoints/chat_endpoints");
const commentRouter = require("./Endpoints/comment_endpoints");
const searchRouter = require("./Endpoints/search_endpoints");
const { rankerName } = require("./Database_scripts/search_scripts");

const app = express();

app.use(
  cors({
    origin: process.env.FRONTEND_ORIGIN || process.env.CLIENT_ORIGIN || "http://localhost:5173",
    credentials: true,
  })
);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    search: {
      configured: Boolean(process.env.DATABASE_URL),
      ranker: rankerName(),
    },
  });
});

app.use("/api/auth", authRouter);
app.use("/api/conversations", chatRouter);
app.use("/api", votesRouter);
app.use("/api", commentRouter);
app.use("/api", searchRouter);

app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err, req, res, next) => {
  console.error("[app]", err);
  res.status(500).json({ error: "Internal server error" });
});

const server = http.createServer(app);
initSocket(server);

const PORT = Number(process.env.PORT || 3000);
if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

module.exports = app;
