import { env } from '../config/env.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { loadAuthUser } from './authenticate.js';

// A stable code the client can act on, as with HTTP errors.
const refuse = (code) => {
  const error = new Error(code);
  error.data = { code };
  return error;
};

// WebSocket upgrades skip CORS, so the Origin is checked here, the same way checkOrigin does.
// Clients that are not browsers send no Origin.
export const allowSocketRequest = (req, callback) => {
  const { origin } = req.headers;
  callback(null, !origin || env.corsOrigins.includes(origin));
};

// The same token checks and fresh user load as `authenticate` (FR-2b). The token travels in the
// handshake body, never the query string, so it stays out of access logs.
export const socketAuth = async (socket, next) => {
  const verified = verifyAccessToken(socket.handshake.auth?.token);
  if (!verified) {
    next(refuse('UNAUTHENTICATED'));
    return;
  }
  try {
    const user = await loadAuthUser(verified.userId);
    if (!user) {
      next(refuse('UNAUTHENTICATED'));
      return;
    }
    socket.data.user = user;
    socket.data.expiresAt = verified.expiresAt;
    next();
  } catch (error) {
    console.error('Socket authentication failed:', error);
    next(refuse('SERVER_ERROR'));
  }
};
