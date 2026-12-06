import cron from 'node-cron';
import { runAggregationShortfallJob } from './aggregationShortfallJob.js';
import { runAutoAcceptDeliveryJob } from './autoAcceptDeliveryJob.js';
import { runExpireDemandRequestsJob } from './expireDemandRequestsJob.js';
import { runExpirePricesJob } from './expirePricesJob.js';
import { runExpireUnansweredOrdersJob } from './expireUnansweredOrdersJob.js';
import { runExpireUnconfirmedChangesJob } from './expireUnconfirmedChangesJob.js';
import { runExpireUnpaidOrdersJob } from './expireUnpaidOrdersJob.js';
import { runPurgeTokensJob } from './purgeTokensJob.js';

// Order deadlines are hours long; checking every five minutes keeps an expiry at most five
// minutes late, and the endpoints check the deadline themselves meanwhile.
const JOBS = [
  { name: 'Purge tokens', schedule: '0 * * * *', run: runPurgeTokensJob },
  { name: 'Auto-expire prices', schedule: '15 * * * *', run: runExpirePricesJob },
  // Hourly, so requests expire soon after midnight in Dhaka; readers check the date meanwhile.
  { name: 'Expire demand requests', schedule: '5 * * * *', run: runExpireDemandRequestsJob },
  { name: 'Expire unanswered orders', schedule: '*/5 * * * *', run: runExpireUnansweredOrdersJob },
  {
    name: 'Expire unconfirmed changes',
    schedule: '*/5 * * * *',
    run: runExpireUnconfirmedChangesJob,
  },
  { name: 'Aggregation shortfall', schedule: '*/5 * * * *', run: runAggregationShortfallJob },
  { name: 'Expire unpaid orders', schedule: '*/5 * * * *', run: runExpireUnpaidOrdersJob },
  { name: 'Auto-accept delivery', schedule: '*/5 * * * *', run: runAutoAcceptDeliveryJob },
];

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
