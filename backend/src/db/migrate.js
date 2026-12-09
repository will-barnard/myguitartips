// Numbered .sql migrations applied on boot, tracked in schema_migrations.
// Postgres is a Beachhead stateful service, so docker-entrypoint-initdb.d
// would run exactly once, ever — schema changes go here instead.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const LOCK = 648_201; // arbitrary, app-specific

export async function migrate() {
  const client = await pool.connect();
  try {
    // One booting process at a time: backend and worker both call this, and
    // blue/green deploys overlap.
    await client.query('SELECT pg_advisory_lock($1)', [LOCK]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((r) => r.name));
    const files = (await fs.readdir(dir)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = await fs.readFile(path.join(dir, f), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
        await client.query('COMMIT');
        console.log(`[migrate] applied ${f}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`migration ${f} failed: ${err.message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK]).catch(() => {});
    client.release();
  }
}

// Postgres may still be finishing init after its healthcheck passes.
export async function migrateWithRetry(tag) {
  for (let i = 0; ; i++) {
    try { return await migrate(); } catch (err) {
      if (i >= 10 || !/ECONNREFUSED|starting up|ENOTFOUND|timeout/i.test(err.message)) throw err;
      console.warn(`[${tag}] database not ready (${err.message}); retrying`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
