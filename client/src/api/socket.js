import { io } from "socket.io-client";

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || "http://localhost:3000";

export const socket = io(SOCKET_URL, {
  autoConnect: false,
  withCredentials: true,
});

export function connectSocket(token) {
  socket.auth = token ? { token } : {};
  if (!socket.connected) {
    socket.connect();
  }
}

export function disconnectSocket() {
  socket.auth = {};
  socket.disconnect();
}