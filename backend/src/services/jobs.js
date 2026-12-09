// In-process scheduler for the API container (media work runs in the
// worker container instead). Beachhead keeps backend out of auto-pause.
import { backupDueToday, runBackup, recordBackupError, bucket } from './backups.js';
import { sweepSessions } from './auth.js';

const running = new Set();
function every(name, ms, fn, { runNow = false } = {}) {
  const run = async () => {
    if (running.has(name)) return; // previous run still going (e.g. NAS retry backoff)
    running.add(name);
    try { await fn(); } catch (err) { console.warn(`[jobs] ${name}: ${err.message}`); } finally { running.delete(name); }
  };
  if (runNow) setTimeout(run, 5_000).unref();
  return setInterval(run, ms).unref();
}

export function startJobs() {
  every('session-sweep', 6 * 3600e3, sweepSessions, { runNow: true });
  if (bucket()) {
    every('backup', 15 * 60e3, async () => {
      if (!(await backupDueToday())) return;
      try {
        const { key } = await runBackup();
        console.log(`[backup] wrote ${key}`);
      } catch (err) {
        await recordBackupError(err);
        throw err;
      }
    });
  } else {
    console.warn('[jobs] BREW_BUCKET_URL/KEY not set — nightly database backups are off');
  }
}
