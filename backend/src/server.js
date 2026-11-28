import app from './app.js';
import { env } from './config/env.js';
import { closePool } from './config/db.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

const server = app.listen(env.port, (error) => {
  // Express 5 passes listen errors, such as a busy port, to this callback.
  if (error) {
    console.error('Could not start the server:', error);
    process.exit(1);
  }
  console.log(`HarvestX API listening on port ${env.port}`);
  startScheduler();
});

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
