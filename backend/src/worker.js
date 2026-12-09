// Media worker: one job at a time from the Postgres queue. Woken by
// LISTEN/NOTIFY when the API enqueues, polls every 15s as a fallback.
import fs from 'node:fs/promises';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { migrateWithRetry } from './db/migrate.js';
import * as queue from './services/queue.js';
import { processAsset, markFailed } from './services/processing.js';
import { sweep } from './services/media.js';

const handlers = {
  'media.process': async ({ assetId }) => processAsset(assetId),
};

let stopping = false;
let wake = () => {};
let current = null;

async function drain() {
  for (;;) {
    if (stopping) return;
    const job = await queue.claim();
    if (!job) return;
    current = job;
    const started = Date.now();
    try {
      const handler = handlers[job.kind];
      if (!handler) throw Object.assign(new Error(`No handler for job kind ${job.kind}`), { permanent: true });
      const out = await handler(job.payload);
      await queue.complete(job.id);
      console.log(`[worker] ${job.kind} #${job.id} done in ${((Date.now() - started) / 1000).toFixed(1)}s`, out || '');
    } catch (err) {
      const final = await queue.fail(job, err);
      console.warn(`[worker] ${job.kind} #${job.id} attempt ${job.attempts} failed${final ? ' (giving up)' : ''}: ${err.message}`);
      if (final && job.kind === 'media.process') await markFailed(job.payload.assetId, err.message);
    } finally {
      current = null;
    }
  }
}

async function listen() {
  // A dedicated connection: LISTEN only works on a session that stays open.
  const client = await pool.connect();
  client.on('notification', () => wake());
  client.on('error', (err) => { console.warn(`[worker] listen connection lost: ${err.message}`); });
  await client.query(`LISTEN ${queue.CHANNEL}`);
}

async function main() {
  await migrateWithRetry('worker');
  await fs.mkdir(config.workDir, { recursive: true });
  await listen().catch((err) => console.warn(`[worker] LISTEN failed, polling only: ${err.message}`));
  console.log('[worker] ready');

  let lastSweep = 0;
  while (!stopping) {
    try {
      await drain();
      if (Date.now() - lastSweep > 24 * 3600e3) {
        lastSweep = Date.now();
        const s = await sweep().catch((err) => ({ error: err.message }));
        await queue.prune().catch(() => {});
        console.log('[worker] daily sweep', s);
      }
    } catch (err) {
      console.warn(`[worker] loop error: ${err.message}`);
    }
    await new Promise((r) => { wake = r; setTimeout(r, 15_000); });
  }
}

const shutdown = async () => {
  // Take nothing new, and hand an in-flight encode straight back to the
  // queue (without spending an attempt) so the next worker starts it now
  // instead of waiting out the 30-minute lease. Redeploys hit this.
  stopping = true;
  wake();
  if (current) {
    await pool.query(
      `UPDATE jobs SET status = 'queued', attempts = GREATEST(attempts - 1, 0), locked_until = NULL WHERE id = $1 AND status = 'running'`,
      [current.id],
    ).catch(() => {});
  }
  pool.end().finally(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main().catch((err) => { console.error('[worker] fatal', err); process.exit(1); });
