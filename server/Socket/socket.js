const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

let io = null;

function getCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  const part = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : null;
}

function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      getCookie(socket.handshake.headers?.cookie, "accesstoken");

    if (!token) {
      return next(new Error("Unauthorized"));
    }

    try {
      const data = jwt.verify(token, process.env.ACCESS_SECRET, {
        algorithms: ["HS256"],
      });
      socket.userId = String(data.id);
      next();
    } catch (err) {
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.userId}`);
  });

  return io;
}

function getIO() {
  return io;
}

module.exports = { initSocket, getIO };