// Health of the moving parts, in words an admin can act on.
import { Router } from 'express';
import { ah } from '../../lib/http.js';
import { query } from '../../db/pool.js';
import { config } from '../../config.js';
import { r2Configured } from '../../services/r2.js';
import { emailConfigured } from '../../services/email.js';
import * as backups from '../../services/backups.js';
import { requireRole } from '../../middleware/session.js';

const r = Router();

r.get('/', ah(async (_req, res) => {
  const [{ rows: [counts] }, { rows: jobs }, backup] = await Promise.all([
    query(`SELECT (SELECT count(*)::int FROM users) AS users,
                  (SELECT count(*)::int FROM users WHERE cardinality(roles) = 0) AS students,
                  (SELECT count(*)::int FROM courses WHERE status = 'published') AS published_courses,
                  (SELECT count(*)::int FROM entitlements WHERE revoked_at IS NULL) AS entitlements,
                  (SELECT count(*)::int FROM pending_grants WHERE claimed_at IS NULL AND revoked_at IS NULL) AS pending_grants,
                  (SELECT count(*)::int FROM assets WHERE deleted_at IS NULL) AS files,
                  (SELECT COALESCE(sum(bytes), 0)::bigint FROM assets WHERE deleted_at IS NULL) AS original_bytes`),
    query(`SELECT status, count(*)::int AS n FROM jobs WHERE updated_at > now() - interval '7 days' GROUP BY status`),
    backups.status(),
  ]);
  const { rows: failed } = await query(
    `SELECT id, title, error, updated_at FROM assets WHERE status = 'failed' AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 20`);
  res.json({
    publicUrl: config.publicUrl,
    checks: {
      email: emailConfigured() ? { ok: true } : { ok: false, fix: 'Set RESEND_API_KEY (and verify myguitartips.org in Resend). Until then no verification, reset or access emails go out.' },
      storage: r2Configured() ? { ok: true } : { ok: false, fix: 'Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY. Until then nothing can be uploaded or played.' },
      publicMedia: config.r2.publicBaseUrl ? { ok: true } : { ok: false, fix: 'Set R2_PUBLIC_BASE_URL to the public bucket’s custom domain.' },
      backups: !backup.configured
        ? { ok: false, fix: 'Set BREW_BUCKET_URL and BREW_BUCKET_KEY to turn on nightly database backups.' }
        : backup.lastError ? { ok: false, fix: `Last backup attempt failed: ${backup.lastError}` } : { ok: true, lastOkAt: backup.lastOkAt },
      checkout: { ok: false, fix: 'Phase 2: Stripe isn’t connected yet.' },
    },
    counts,
    jobs: Object.fromEntries(jobs.map((j) => [j.status, j.n])),
    failedFiles: failed,
  });
}));

r.get('/audit', requireRole('admin'), ah(async (req, res) => {
  const { rows } = await query(
    `SELECT a.*, u.email AS actor_email FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
     ORDER BY a.created_at DESC LIMIT 300`);
  res.json({ entries: rows });
}));

export default r;
