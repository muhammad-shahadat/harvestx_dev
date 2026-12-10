import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import healthRoute from './routes/healthRoute.js';
import apiRoute from './routes/index.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';

const app = express();

// Behind a proxy, req.ip is the proxy unless told how many hops to trust.
app.set('trust proxy', env.trustProxy);

app.use(helmet());
// An empty list refuses every cross-origin request; there is no wildcard fallback.
app.use(cors({ origin: [...env.corsOrigins], credentials: true }));
if (env.nodeEnv !== 'test') {
  app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));
}
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.use(healthRoute);
app.use('/api/v1', apiRoute);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
