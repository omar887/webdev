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


const app = express();

app.use(
  cors({
    origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
    credentials: true,
  })
);
app.use(express.json());
app.use(cookieParser());

app.use("/api/auth", authRouter);
app.use("/api/conversations", chatRouter);
app.use("/api", votesRouter);
app.use("/api", commentRouter);

const server = http.createServer(app);
initSocket(server);


const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});