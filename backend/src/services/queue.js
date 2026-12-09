// Postgres job queue. enqueue() inside the caller's transaction (so a job
// exists iff its data committed) and NOTIFY wakes the worker immediately;
// the worker also polls, so a missed notification only costs seconds.
import { query } from '../db/pool.js';

export const CHANNEL = 'mgt_jobs';

export async function enqueue(c, kind, payload, { delaySeconds = 0, maxAttempts = 3 } = {}) {
  const q = c ? c.query.bind(c) : query;
  const { rows: [job] } = await q(
    `INSERT INTO jobs (kind, payload, run_after, max_attempts) VALUES ($1, $2, now() + make_interval(secs => $3), $4) RETURNING id`,
    [kind, payload, delaySeconds, maxAttempts],
  );
  await q(`SELECT pg_notify('${CHANNEL}', $1)`, [String(job.id)]);
  return job.id;
}

// Takes one runnable job. A "running" job whose lease expired (worker
// crashed or was redeployed mid-encode) is taken again.
export async function claim(leaseMinutes = 30) {
  const { rows: [job] } = await query(
    `UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = now(),
            locked_until = now() + make_interval(mins => $1)
     WHERE id = (
       SELECT id FROM jobs
       WHERE (status = 'queued' AND run_after <= now()) OR (status = 'running' AND locked_until < now())
       ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
     RETURNING *`,
    [leaseMinutes],
  );
  return job || null;
}

export async function complete(id) {
  await query(`UPDATE jobs SET status = 'done', locked_until = NULL, last_error = NULL, updated_at = now() WHERE id = $1`, [id]);
}

// Returns true when the job is out of attempts.
export async function fail(job, err) {
  const final = job.attempts >= job.max_attempts || err.permanent;
  const backoff = Math.min(30 * 2 ** job.attempts, 1800);
  await query(
    `UPDATE jobs SET status = $2, last_error = $3, locked_until = NULL, updated_at = now(),
            run_after = now() + make_interval(secs => $4) WHERE id = $1`,
    [job.id, final ? 'failed' : 'queued', String(err.message).slice(0, 1000), backoff],
  );
  return final;
}

export async function prune() {
  await query(`DELETE FROM jobs WHERE status = 'done' AND updated_at < now() - interval '14 days'`);
}
