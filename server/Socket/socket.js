const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

let io = null;

function getCookie(cookieHeader, name) {
  if (!cookieHeader) {
    return null;
  }
  const parts = cookieHeader.split(";");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i].trim();
    if (part.startsWith(name + "=")) {
      return decodeURIComponent(part.substring(name.length + 1));
    }
  }
  return null;
}

function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
      credentials: true,
    },
  });

  // check the login token before letting the socket connect
  io.use(function (socket, next) {
    let token = null;
    if (socket.handshake.auth && socket.handshake.auth.token) {
      token = socket.handshake.auth.token;
    } else {
      token = getCookie(socket.handshake.headers.cookie, "accesstoken");
    }

    if (!token) {
      return next(new Error("Unauthorized"));
    }

    try {
      const data = jwt.verify(token, process.env.ACCESS_SECRET, { algorithms: ["HS256"] });
      socket.userId = String(data.id);
      next();
    } catch (err) {
      next(new Error("Unauthorized"));
    }
  });

  // every user gets their own room, the server sends chat events there
  io.on("connection", function (socket) {
    socket.join("user:" + socket.userId);
  });

  return io;
}

function getIO() {
  return io;
}

module.exports = { initSocket, getIO };
