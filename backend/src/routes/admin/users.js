import { Router } from 'express';
import { ah, json, int } from '../../lib/http.js';
import { query } from '../../db/pool.js';
import { notFound } from '../../lib/errors.js';
import * as auth from '../../services/auth.js';
import { audit } from '../../services/audit.js';

const r = Router();

r.get('/', ah(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const staffOnly = req.query.staff === '1';
  const { rows } = await query(
    `SELECT u.id, u.email, u.display_name, u.roles, u.email_verified_at, u.disabled_at, u.created_at,
            (SELECT max(last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen_at,
            (SELECT count(*)::int FROM entitlements e WHERE e.user_id = u.id AND e.revoked_at IS NULL) AS course_count,
            t.display_name AS teacher_name, t.bio AS teacher_bio
     FROM users u LEFT JOIN teachers t ON t.user_id = u.id
     WHERE ($1 = '' OR u.email LIKE $2 OR lower(u.display_name) LIKE $2)
       AND (NOT $3::boolean OR cardinality(u.roles) > 0)
     ORDER BY cardinality(u.roles) DESC, u.created_at DESC LIMIT 200`,
    [q, `%${q}%`, staffOnly],
  );
  const { rows: invites } = await query(
    `SELECT email, data->'roles' AS roles, expires_at, used_at, created_at FROM email_tokens
     WHERE purpose = 'staff' AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC`);
  res.json({ users: rows, invites });
}));

r.post('/invite', json, ah(async (req, res) => res.status(201).json(await auth.inviteStaff(req.user, req.body))));

r.put('/:id/roles', json, ah(async (req, res) => {
  const u = await auth.setRoles(req.user, int(req.params.id, 'id', { min: 1 }), Array.isArray(req.body.roles) ? req.body.roles : []);
  res.json({ id: u.id, roles: u.roles });
}));

// Disabling also signs them out everywhere. Their purchases stay on record.
r.put('/:id/disabled', json, ah(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1 });
  const { rows: [u] } = await query(
    `UPDATE users SET disabled_at = CASE WHEN $2 THEN now() ELSE NULL END, updated_at = now()
     WHERE id = $1 AND NOT ('superadmin' = ANY(roles)) RETURNING id, disabled_at`, [id, Boolean(req.body.disabled)]);
  if (!u) throw notFound('No such user (or it’s the superadmin)');
  if (u.disabled_at) await query('DELETE FROM sessions WHERE user_id = $1', [id]);
  await audit(req.user.id, req.body.disabled ? 'user.disable' : 'user.enable', 'user', id);
  res.json(u);
}));

// Teacher profile shown on course pages.
r.put('/:id/teacher', json, ah(async (req, res) => {
  const id = int(req.params.id, 'id', { min: 1 });
  const { rows: [t] } = await query(
    `UPDATE teachers SET display_name = COALESCE(NULLIF($2, ''), display_name), bio = $3, updated_at = now()
     WHERE user_id = $1 RETURNING *`,
    [id, String(req.body.displayName || '').trim().slice(0, 80), String(req.body.bio || '').trim().slice(0, 2000)]);
  if (!t) throw notFound('That user isn’t a teacher');
  res.json(t);
}));

export default r;
