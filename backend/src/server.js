import { createApp } from './app.js';
import { config } from './config.js';
import { migrateWithRetry } from './db/migrate.js';
import { pool } from './db/pool.js';
import { startJobs } from './services/jobs.js';
import { r2Configured } from './services/r2.js';
import { emailConfigured } from './services/email.js';

async function main() {
  await migrateWithRetry('boot');
  const server = createApp().listen(config.port, () => {
    console.log(`[boot] myguitartips API on :${config.port} (${config.publicUrl})`);
    if (!r2Configured()) console.warn('[boot] R2 not configured — uploads and lesson media are off');
    if (!emailConfigured()) console.warn('[boot] RESEND_API_KEY not set — emails are logged, not sent');
  });
  server.headersTimeout = 65_000;
  startJobs();

  const shutdown = () => { server.close(() => pool.end().finally(() => process.exit(0))); setTimeout(() => process.exit(0), 10_000).unref(); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => { console.error('[boot] fatal', err); process.exit(1); });
