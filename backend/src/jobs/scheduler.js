import cron from 'node-cron';
import { runPurgeTokensJob } from './purgeTokensJob.js';

const JOBS = [{ name: 'Purge tokens', schedule: '0 * * * *', run: runPurgeTokensJob }];

let tasks = [];

export const startScheduler = () => {
  tasks = JOBS.map(({ name, schedule, run }) =>
    cron.schedule(
      schedule,
      async () => {
        // A failed run is logged and retried at the next tick.
        try {
          await run();
        } catch (error) {
          console.error(`Job "${name}" failed:`, error);
        }
      },
      { name, noOverlap: true },
    ),
  );
};

export const stopScheduler = async () => {
  await Promise.all(tasks.map((task) => task.stop()));
  tasks = [];
};
