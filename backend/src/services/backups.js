// Nightly pg_dump → brew-bucket backups/myguitartips/db-YYYY-MM-DD.sql.gz.
// Database only: course media lives in R2 and the brothers keep their
// original video files. The backups bucket's retention does the cleanup.
// A 503 means the NAS is asleep: retry with backoff, never alert on it.
import { spawn } from 'node:child_process';
import { createGzip } from 'node:zlib';
import { BrewBucket } from '../lib/brew-bucket.js';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { misconfigured } from '../lib/errors.js';

let client = null;
export function bucket() {
  if (!config.brewBucket.url || !config.brewBucket.key) return null;
  if (!client) client = new BrewBucket({ baseUrl: config.brewBucket.url, apiKey: config.brewBucket.key });
  return client;
}

const isTransient = (err) => !err.status || err.status === 503 || err.status >= 520 || err.status === 429;

async function withRetry(fn, { attempts = 6, baseMs = 60_000 } = {}) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (err) {
      last = err;
      if (!isTransient(err)) throw err;
      await new Promise((r) => setTimeout(r, baseMs * 2 ** i));
    }
  }
  throw last;
}

function dumpStream() {
  const child = spawn('pg_dump', ['--no-owner', '--no-privileges', '-h', config.db.host, '-p', String(config.db.port),
    '-U', config.db.user, config.db.database], { env: { ...process.env, PGPASSWORD: config.db.password } });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`pg_dump exited ${code}: ${stderr.trim()}`))));
  });
  return { stream: child.stdout.pipe(createGzip()), done };
}

export async function runBackup() {
  const bb = bucket();
  if (!bb) throw misconfigured('BREW_BUCKET_URL / BREW_BUCKET_KEY not set — backups are off');
  const stamp = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in TZ
  const key = `myguitartips/db-${stamp}.sql.gz`;
  await withRetry(async () => {
    // Fresh dump each attempt; a stream can't be replayed.
    const { stream, done } = dumpStream();
    await Promise.all([bb.put(config.brewBucket.backupBucket, key, stream, { contentType: 'application/gzip' }), done]);
  }, { baseMs: Number(process.env.BACKUP_RETRY_BASE_MS || 60_000) });
  await query(`INSERT INTO job_runs (name, last_ok_at, last_error) VALUES ('backup', now(), NULL)
               ON CONFLICT (name) DO UPDATE SET last_ok_at = now(), last_error = NULL, updated_at = now()`);
  return { key };
}

export async function backupDueToday() {
  const now = new Date();
  if (now.getHours() < config.backupHour) return false;
  const { rows } = await query(`SELECT last_ok_at FROM job_runs WHERE name = 'backup'`);
  const last = rows[0]?.last_ok_at;
  return !last || new Date(last).toLocaleDateString('en-CA') !== now.toLocaleDateString('en-CA');
}

export async function recordBackupError(err) {
  await query(`INSERT INTO job_runs (name, last_error) VALUES ('backup', $1)
               ON CONFLICT (name) DO UPDATE SET last_error = $1, updated_at = now()`, [String(err.message).slice(0, 500)]);
}

export async function status() {
  const { rows: [r] } = await query(`SELECT * FROM job_runs WHERE name = 'backup'`);
  return { configured: Boolean(bucket()), lastOkAt: r?.last_ok_at || null, lastError: r?.last_error || null };
}
