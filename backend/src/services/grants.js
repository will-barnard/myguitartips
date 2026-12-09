// Access grants. Everything that unlocks a course ends up as an
// entitlements row; this file is the manual path teachers use for people
// who already bought the book elsewhere, plus the shared helpers.
import { query, tx } from '../db/pool.js';
import { badRequest, notFound } from '../lib/errors.js';
import { EMAIL_RE } from '../lib/http.js';
import { config } from '../config.js';
import * as mail from './email.js';
import { audit } from './audit.js';
import { assertCourses } from './permissions.js';
import { hasRole } from '../middleware/session.js';

export async function hasAccess(user, courseId) {
  if (!user) return false;
  const { rows } = await query(
    `SELECT 1 FROM entitlements WHERE user_id = $1 AND course_id = $2 AND revoked_at IS NULL
       AND (expires_at IS NULL OR expires_at > now()) LIMIT 1`,
    [user.id, courseId],
  );
  return rows.length > 0;
}

// Called inside a transaction once an inbox is proven.
export async function claimPendingGrants(c, userId, email) {
  const { rows } = await c.query(
    `UPDATE pending_grants SET claimed_at = now(), claimed_by = $1
     WHERE email = $2 AND claimed_at IS NULL AND revoked_at IS NULL RETURNING *`,
    [userId, email],
  );
  for (const g of rows) {
    await c.query(
      `INSERT INTO entitlements (user_id, course_id, source, granted_by, note)
       SELECT $1, $2, 'manual', $3, $4
       WHERE NOT EXISTS (SELECT 1 FROM entitlements WHERE user_id = $1 AND course_id = $2 AND revoked_at IS NULL)`,
      [userId, g.course_id, g.granted_by, g.note],
    );
  }
  return rows.length;
}

// Parse "a@x.com, b@y.com\nc@z.com" — or a pasted CSV/spreadsheet column —
// into unique emails, and report what didn't look like one.
export function parseEmails(input) {
  const tokens = (Array.isArray(input) ? input.join('\n') : String(input || '')).split(/[\s,;<>"']+/).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const emails = [...new Set(tokens.filter((t) => EMAIL_RE.test(t)))];
  const rejected = [...new Set(tokens.filter((t) => t.includes('@') && !EMAIL_RE.test(t)))];
  return { emails, rejected };
}

export async function grant(actor, { emails: rawEmails, courseIds: rawCourseIds, note = '', notify = true }) {
  const courseIds = [...new Set((rawCourseIds || []).map(Number))].filter(Number.isInteger);
  if (!courseIds.length) throw badRequest('Pick at least one course');
  await assertCourses(actor, courseIds);
  const { rows: courses } = await query('SELECT id, slug, title FROM courses WHERE id = ANY($1::bigint[])', [courseIds]);
  if (courses.length !== courseIds.length) throw notFound('One of those courses doesn’t exist');
  const { emails, rejected } = parseEmails(rawEmails);
  if (!emails.length) throw badRequest('Paste at least one email address');
  if (emails.length > 500) throw badRequest('That’s more than 500 addresses — split it into batches');
  const cleanNote = String(note || '').trim().slice(0, 300);

  const results = [];
  for (const email of emails) {
    // One transaction per person: a bad row never undoes the rest of the batch.
    const r = await tx(async (c) => {
      const { rows: [u] } = await c.query('SELECT * FROM users WHERE email = $1', [email]);
      if (u?.email_verified_at) {
        const added = [];
        for (const course of courses) {
          const { rowCount } = await c.query(
            `INSERT INTO entitlements (user_id, course_id, source, granted_by, note)
             SELECT $1, $2, 'manual', $3, $4
             WHERE NOT EXISTS (SELECT 1 FROM entitlements WHERE user_id = $1 AND course_id = $2 AND revoked_at IS NULL)`,
            [u.id, course.id, actor.id, cleanNote],
          );
          if (rowCount) added.push(course);
        }
        await audit(actor.id, 'grant.create', 'user', u.id, { email, courseIds: added.map((x) => x.id), note: cleanNote }, c);
        return { email, status: added.length ? 'granted' : 'already', added };
      }
      // No account, or not verified yet: hold it until the inbox is proven.
      const pending = [];
      for (const course of courses) {
        const { rowCount: has } = u
          ? await c.query('SELECT 1 FROM entitlements WHERE user_id = $1 AND course_id = $2 AND revoked_at IS NULL', [u.id, course.id])
          : { rowCount: 0 };
        if (has) continue;
        const { rowCount } = await c.query(
          `INSERT INTO pending_grants (email, course_id, granted_by, note) VALUES ($1, $2, $3, $4)
           ON CONFLICT (email, course_id) WHERE claimed_at IS NULL AND revoked_at IS NULL DO NOTHING`,
          [email, course.id, actor.id, cleanNote],
        );
        pending.push({ ...course, isNew: rowCount > 0 });
      }
      if (!pending.length) return { email, status: 'already', added: [] };
      const { issueToken } = await import('./auth.js');
      const token = await issueToken(c, { purpose: 'claim', email, userId: u?.id || null, createdBy: actor.id });
      await audit(actor.id, 'grant.pending', 'email', email, { courseIds: pending.map((x) => x.id), note: cleanNote }, c);
      return { email, status: 'pending', added: pending, token, hasAccount: Boolean(u) };
    });
    results.push(r);
  }

  // Email after commit, so a slow or failing provider never blocks the grant.
  for (const r of results) {
    if (r.status === 'already') continue;
    const link = r.token ? `${config.publicUrl}/claim/${r.token}` : null;
    if (notify) {
      try {
        if (r.status === 'granted') await mail.sendGrantNotice(r.email, r.added);
        else await mail.sendGrantClaim(r.email, r.token, r.added.map((x) => x.title), r.hasAccount);
        r.emailed = true;
      } catch (err) {
        r.emailed = false;
        r.emailError = err.message;
      }
    }
    // If the email didn't go (or notify was off), the teacher can send the link themselves.
    if (r.token && !r.emailed) r.link = link;
    delete r.token;
    r.courses = r.added.map((x) => x.title);
    delete r.added;
    delete r.hasAccount;
  }
  return {
    results,
    rejected,
    summary: {
      granted: results.filter((r) => r.status === 'granted').length,
      pending: results.filter((r) => r.status === 'pending').length,
      already: results.filter((r) => r.status === 'already').length,
    },
  };
}

// Entitlements and pending grants for courses the actor manages.
export async function list(actor, { courseId, q }) {
  const params = [];
  const where = [];
  if (courseId) { params.push(Number(courseId)); where.push(`x.course_id = $${params.length}`); }
  if (!hasRole(actor, 'admin')) { params.push(actor.id); where.push(`x.course_id IN (SELECT course_id FROM course_teachers WHERE user_id = $${params.length})`); }
  if (q) { params.push(`%${String(q).toLowerCase()}%`); where.push(`x.email LIKE $${params.length}`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { rows } = await query(
    `SELECT * FROM (
       SELECT 'entitlement' AS type, e.id, u.email, e.course_id, e.source, e.note, e.created_at, e.revoked_at,
              true AS claimed, g.email AS granted_by_email
       FROM entitlements e JOIN users u ON u.id = e.user_id LEFT JOIN users g ON g.id = e.granted_by
       UNION ALL
       SELECT 'pending', p.id, p.email, p.course_id, 'manual', p.note, p.created_at, p.revoked_at,
              false, g.email
       FROM pending_grants p LEFT JOIN users g ON g.id = p.granted_by WHERE p.claimed_at IS NULL
     ) x ${w}
     ORDER BY x.created_at DESC LIMIT 1000`,
    params,
  );
  return rows;
}

export async function revoke(actor, { type, id }) {
  const table = type === 'pending' ? 'pending_grants' : type === 'entitlement' ? 'entitlements' : null;
  if (!table) throw badRequest('type must be entitlement or pending');
  return tx(async (c) => {
    const { rows: [row] } = await c.query(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
    if (!row) throw notFound('No such grant');
    await assertCourses(actor, [row.course_id]);
    if (row.revoked_at) return { already: true };
    if (table === 'entitlements') {
      await c.query('UPDATE entitlements SET revoked_at = now(), revoked_by = $2 WHERE id = $1', [id, actor.id]);
    } else {
      await c.query('UPDATE pending_grants SET revoked_at = now() WHERE id = $1', [id]);
    }
    await audit(actor.id, 'grant.revoke', table, id, { courseId: row.course_id, source: row.source || 'manual' }, c);
    return { revoked: true };
  });
}

// Resend the claim email for someone who never clicked it.
export async function resendClaim(actor, pendingId) {
  const { rows: [p] } = await query('SELECT * FROM pending_grants WHERE id = $1 AND claimed_at IS NULL AND revoked_at IS NULL', [pendingId]);
  if (!p) throw notFound('No open grant with that id');
  await assertCourses(actor, [p.course_id]);
  const { rows: courses } = await query(
    `SELECT c.title FROM pending_grants g JOIN courses c ON c.id = g.course_id WHERE g.email = $1 AND g.claimed_at IS NULL AND g.revoked_at IS NULL`, [p.email]);
  const { rows: [u] } = await query('SELECT id FROM users WHERE email = $1', [p.email]);
  const { issueToken } = await import('./auth.js');
  const token = await tx((c) => issueToken(c, { purpose: 'claim', email: p.email, userId: u?.id || null, createdBy: actor.id }));
  try {
    await mail.sendGrantClaim(p.email, token, courses.map((x) => x.title), Boolean(u));
    return { emailed: true };
  } catch (err) {
    return { emailed: false, emailError: err.message, link: `${config.publicUrl}/claim/${token}` };
  }
}
