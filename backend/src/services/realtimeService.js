import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { allowSocketRequest, socketAuth } from '../middlewares/socketAuth.js';

// API_PLAN §14: sockets only deliver. Messages are sent with the HTTP endpoint, so clients have
// nothing to send and the buffer limit stays small.
const MAX_CLIENT_PACKET_BYTES = 4 * 1024;

let io = null;

const roomOf = (userId) => `user:${userId}`;

export const attachRealtime = (httpServer) => {
  io = new Server(httpServer, {
    serveClient: false,
    maxHttpBufferSize: MAX_CLIENT_PACKET_BYTES,
    cors: { origin: [...env.corsOrigins], credentials: true },
    allowRequest: allowSocketRequest,
  });
  io.use(socketAuth);
  io.on('connection', (socket) => {
    socket.join(roomOf(socket.data.user.id));
    // An access token lives 15 minutes. The connection must not outlive it, so the client
    // reconnects with a fresh token and the account is checked again.
    const timer = setTimeout(() => socket.disconnect(true), socket.data.expiresAt - Date.now());
    timer.unref();
    socket.on('disconnect', () => clearTimeout(timer));
  });
  return io;
};

// Call after COMMIT (see onCommit in config/db.js). Without an attached server, as in HTTP-only
// tests, there is nobody to tell.
export const emitToUser = (userId, event, payload) => {
  io?.to(roomOf(userId)).emit(event, payload);
};

// A banned user's open connection must stop receiving at once.
export const disconnectUser = (userId) => {
  io?.in(roomOf(userId)).disconnectSockets(true);
};

// Open WebSockets would otherwise keep the HTTP server from closing.
export const closeRealtime = () => {
  if (!io) {
    return;
  }
  io.disconnectSockets(true);
  io = null;
};
