import createHttpError from 'http-errors';
import passport from 'passport';
import { ExtractJwt, Strategy as JwtStrategy } from 'passport-jwt';
import { ACCESS_TOKEN_TTL_SECONDS, JWT_ALGORITHM } from '../config/auth.js';
import { withTx } from '../config/db.js';
import { env } from '../config/env.js';
import { findPermissionsByUserId } from '../models/staffPermissionModel.js';
import { findAuthUserById } from '../models/userModel.js';
import { loginRefusalFor } from '../services/authService.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Only the user id comes from the token; everything that grants access is read fresh (FR-2b).
// Also used by the socket.io handshake, so both paths grant the same access.
export const loadAuthUser = (userId) =>
  withTx(async (client) => {
    const user = await findAuthUserById(client, userId);
    if (!user || loginRefusalFor(user.account_status)) {
      return false;
    }
    const permissions = await findPermissionsByUserId(client, user.id);
    return { ...user, permissions };
  });

passport.use(
  'jwt',
  new JwtStrategy(
    {
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: env.jwtAccessSecret,
      algorithms: [JWT_ALGORITHM],
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      // Also refuses a token with no expiry, or one older than we ever issue.
      jsonWebTokenOptions: { maxAge: ACCESS_TOKEN_TTL_SECONDS },
    },
    (payload, done) => {
      if (typeof payload.sub !== 'string' || !UUID.test(payload.sub)) {
        done(null, false);
        return;
      }
      loadAuthUser(payload.sub).then((user) => done(null, user), done);
    },
  ),
);

export const authenticate = (req, res, next) => {
  passport.authenticate('jwt', { session: false }, (error, user) => {
    if (error) {
      next(error);
      return;
    }
    if (!user) {
      next(createHttpError(401, 'Log in to continue', { code: 'UNAUTHENTICATED' }));
      return;
    }
    req.user = user;
    next();
  })(req, res, next);
};
