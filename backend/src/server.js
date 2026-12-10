import app from './app.js';
import { env, startupWarnings } from './config/env.js';
import { closePool } from './config/db.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';
import { attachRealtime, closeRealtime } from './services/realtimeService.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

const server = app.listen(env.port, (error) => {
  // Express 5 passes listen errors, such as a busy port, to this callback.
  if (error) {
    console.error('Could not start the server:', error);
    process.exit(1);
  }
  console.log(`HarvestX API listening on port ${env.port}`);
  for (const warning of startupWarnings(env)) {
    console.warn(`WARNING: ${warning}`);
  }
  startScheduler();
});
// API_PLAN §14: socket.io shares the HTTP port and its authentication.
attachRealtime(server);

let shuttingDown = false;

const shutdown = (signal) => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`${signal} received, shutting down`);

  // A stuck request must not keep the process alive for ever.
  setTimeout(() => {
    console.error('Shutdown timed out');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  stopScheduler().catch((error) => console.error('Could not stop the scheduler:', error));

  // Open sockets would keep server.close from ever finishing.
  closeRealtime();
  // Stop accepting first, so in-flight requests still have the database.
  server.close(async () => {
    try {
      await closePool();
      process.exit(0);
    } catch (error) {
      console.error('Error while closing the database pool:', error);
      process.exit(1);
    }
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
