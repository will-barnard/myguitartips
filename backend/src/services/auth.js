// Self-contained auth (brew-auth is deprecated): a random token in an
// HttpOnly cookie, hashed at rest. First account becomes superadmin; staff
// join by invite; students register themselves.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { query, tx } from '../db/pool.js';
import { config } from '../config.js';
import { badRequest, conflict, unauthorized, notFound, forbidden } from '../lib/errors.js';
import { email as cleanEmail } from '../lib/http.js';
import * as mail from './email.js';
import { claimPendingGrants } from './grants.js';
import { audit } from './audit.js';

const scrypt = promisify(crypto.scrypt);
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

const TTL = { verify: '7 days', reset: '2 hours', staff: '7 days', claim: '30 days' };
export const STAFF_ROLES = ['admin', 'teacher'];

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(pw, stored) {
  const [, saltB64, keyB64] = String(stored).split('$');
  if (!saltB64 || !keyB64) return false;
  const key = await scrypt(pw, Buffer.from(saltB64, 'base64'), 64);
  const expected = Buffer.from(keyB64, 'base64');
  return expected.length === key.length && crypto.timingSafeEqual(expected, key);
}

function checkPassword(pw) {
  if (!pw || String(pw).length < 10) throw badRequest('Password must be at least 10 characters');
  if (String(pw).length > 200) throw badRequest('Password is too long');
  return String(pw);
}

const cleanName = (n) => String(n || '').trim().slice(0, 80);

// What the browser gets back about the signed-in user.
export const publicUser = (u) => u && ({
  id: u.id, email: u.email, displayName: u.display_name, roles: u.roles,
  emailVerified: Boolean(u.email_verified_at),
});

// ── Sessions ───────────────────────────────────────────────────────────────
export async function createSession(userId, req) {
  const t = newToken();
  await query(
    `INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent)
     VALUES ($1, $2, now() + make_interval(days => $3), $4, $5)`,
    [sha256(t), userId, config.sessionDays, req?.ip || null, String(req?.headers?.['user-agent'] || '').slice(0, 300) || null],
  );
  return { token: t, maxAgeMs: config.sessionDays * 86400e3 };
}

export async function userForToken(t) {
  if (!t) return null;
  const { rows } = await query(
    `SELECT u.*, s.last_seen_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.disabled_at IS NULL`,
    [sha256(t)],
  );
  const u = rows[0];
  if (!u) return null;
  // Touch at most hourly — not a write per request.
  if (Date.now() - new Date(u.last_seen_at).getTime() > 3600e3) {
    query('UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1', [sha256(t)]).catch(() => {});
  }
  return u;
}

export async function logout(t) {
  if (t) await query('DELETE FROM sessions WHERE token_hash = $1', [sha256(t)]);
}

export async function sweepSessions() {
  await query('DELETE FROM sessions WHERE expires_at < now()');
  await query(`DELETE FROM email_tokens WHERE expires_at < now() - interval '30 days'`);
}

// ── Emailed tokens ─────────────────────────────────────────────────────────
export async function issueToken(c, { purpose, email, userId = null, data = {}, createdBy = null }) {
  const t = newToken();
  await c.query(
    `INSERT INTO email_tokens (token_hash, purpose, email, user_id, data, created_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + $7::interval)`,
    [sha256(t), purpose, email, userId, data, createdBy, TTL[purpose]],
  );
  return t;
}

// Locks the token row; caller marks it used in the same transaction.
async function takeToken(c, t, purpose) {
  const { rows } = await c.query(
    `SELECT * FROM email_tokens WHERE token_hash = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now() FOR UPDATE`,
    [sha256(String(t || '')), purpose],
  );
  if (!rows[0]) throw notFound('This link is invalid, already used, or expired');
  return rows[0];
}
const useToken = (c, tok) => c.query('UPDATE email_tokens SET used_at = now() WHERE token_hash = $1', [tok.token_hash]);

async function markVerified(c, userId) {
  await c.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1', [userId]);
}

// ── Setup / register / login ───────────────────────────────────────────────
export async function needsSetup() {
  const { rows } = await query('SELECT 1 FROM users LIMIT 1');
  return rows.length === 0;
}

// Bootstrap: only while there are zero users. The advisory lock stops two
// simultaneous first visits both becoming superadmin.
export async function setup({ email, password, displayName }, req) {
  const e = cleanEmail(email);
  const hash = await hashPassword(checkPassword(password));
  const user = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(648202)');
    const { rows: any } = await c.query('SELECT 1 FROM users LIMIT 1');
    if (any.length) throw conflict('Setup is already complete — sign in instead');
    const { rows } = await c.query(
      `INSERT INTO users (email, password_hash, display_name, roles, email_verified_at)
       VALUES ($1, $2, $3, '{superadmin}', now()) RETURNING *`,
      [e, hash, cleanName(displayName)],
    );
    return rows[0];
  });
  return { user, session: await createSession(user.id, req) };
}

export async function register({ email, password, displayName }, req) {
  const e = cleanEmail(email);
  const hash = await hashPassword(checkPassword(password));
  const { user, token } = await tx(async (c) => {
    const { rows: exists } = await c.query('SELECT 1 FROM users WHERE email = $1', [e]);
    if (exists.length) throw conflict('There’s already an account with that email — sign in, or use “Forgot password”');
    const { rows } = await c.query(
      'INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3) RETURNING *',
      [e, hash, cleanName(displayName)],
    );
    return { user: rows[0], token: await issueToken(c, { purpose: 'verify', email: e, userId: rows[0].id }) };
  });
  // The account exists even if the email fails; they can resend from /account.
  await mail.sendVerify(e, token).catch((err) => console.warn(`[auth] verify email to ${e} failed: ${err.message}`));
  return { user, session: await createSession(user.id, req) };
}

export async function login({ email, password }, req) {
  const e = String(email || '').trim().toLowerCase();
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [e]);
  const u = rows[0];
  // Same message either way so the form doesn't reveal who has an account.
  if (!u || !(await verifyPassword(String(password || ''), u.password_hash))) throw unauthorized('Wrong email or password');
  if (u.disabled_at) throw forbidden('This account is disabled — contact us if that’s a mistake');
  return { user: u, session: await createSession(u.id, req) };
}

export async function resendVerification(user) {
  if (user.email_verified_at) return { alreadyVerified: true };
  const t = await tx((c) => issueToken(c, { purpose: 'verify', email: user.email, userId: user.id }));
  await mail.sendVerify(user.email, t);
  return { sent: true };
}

export async function verifyEmail(t) {
  return tx(async (c) => {
    const tok = await takeToken(c, t, 'verify');
    const { rows: [u] } = await c.query('SELECT * FROM users WHERE id = $1 AND email = $2', [tok.user_id, tok.email]);
    if (!u) throw notFound('That account no longer exists');
    await useToken(c, tok);
    await markVerified(c, u.id);
    const claimed = await claimPendingGrants(c, u.id, u.email);
    return { userId: u.id, claimed };
  });
}

// ── Password reset ─────────────────────────────────────────────────────────
// Always "ok" so this can't be used to discover who has an account.
export async function requestReset(email) {
  const e = String(email || '').trim().toLowerCase();
  const { rows: [u] } = await query('SELECT id, email FROM users WHERE email = $1 AND disabled_at IS NULL', [e]);
  if (!u) return;
  const t = await tx((c) => issueToken(c, { purpose: 'reset', email: u.email, userId: u.id }));
  await mail.sendReset(u.email, t);
}

export async function resetPassword(t, password, req) {
  const hash = await hashPassword(checkPassword(password));
  const user = await tx(async (c) => {
    const tok = await takeToken(c, t, 'reset');
    const { rows: [u] } = await c.query(
      'UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1 AND email = $3 RETURNING *', [tok.user_id, hash, tok.email]);
    if (!u) throw notFound('That account no longer exists');
    await useToken(c, tok);
    // A reset link reached the inbox, so the inbox is proven.
    await markVerified(c, u.id);
    await claimPendingGrants(c, u.id, u.email);
    // Sign out everywhere else: a reset is often "someone else had my password".
    await c.query('DELETE FROM sessions WHERE user_id = $1', [u.id]);
    return u;
  });
  return { user, session: await createSession(user.id, req) };
}

export async function changePassword(user, current, next) {
  const { rows: [u] } = await query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  if (!(await verifyPassword(String(current || ''), u.password_hash))) throw badRequest('Current password is wrong');
  await query('UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1', [user.id, await hashPassword(checkPassword(next))]);
}

export async function updateProfile(user, { displayName }) {
  const { rows: [u] } = await query('UPDATE users SET display_name = $2, updated_at = now() WHERE id = $1 RETURNING *', [user.id, cleanName(displayName)]);
  return u;
}

// ── Grant claim links ──────────────────────────────────────────────────────
export async function describeClaim(t) {
  const { rows: [tok] } = await query(
    `SELECT * FROM email_tokens WHERE token_hash = $1 AND purpose = 'claim' AND used_at IS NULL AND expires_at > now()`,
    [sha256(String(t || ''))],
  );
  if (!tok) throw notFound('This link is invalid, already used, or expired — use “Forgot password” with your email to get in');
  const { rows: [u] } = await query('SELECT id FROM users WHERE email = $1', [tok.email]);
  const { rows: courses } = await query(
    `SELECT c.title FROM pending_grants g JOIN courses c ON c.id = g.course_id
     WHERE g.email = $1 AND g.claimed_at IS NULL AND g.revoked_at IS NULL ORDER BY c.sort, c.id`, [tok.email]);
  return { email: tok.email, hasAccount: Boolean(u), courses: courses.map((c) => c.title) };
}

// The link proves the inbox. No account → create one with the password
// given. Existing account → this works like a magic link: sign them in.
export async function claim(t, { password, displayName }, req) {
  const hash = password ? await hashPassword(checkPassword(password)) : null;
  const user = await tx(async (c) => {
    const tok = await takeToken(c, t, 'claim');
    let { rows: [u] } = await c.query('SELECT * FROM users WHERE email = $1 FOR UPDATE', [tok.email]);
    if (!u) {
      if (!hash) throw badRequest('Choose a password to set up your account');
      ({ rows: [u] } = await c.query(
        `INSERT INTO users (email, password_hash, display_name, email_verified_at) VALUES ($1, $2, $3, now()) RETURNING *`,
        [tok.email, hash, cleanName(displayName)],
      ));
    } else if (u.disabled_at) {
      throw forbidden('This account is disabled — contact us if that’s a mistake');
    }
    await useToken(c, tok);
    await markVerified(c, u.id);
    await claimPendingGrants(c, u.id, u.email);
    return u;
  });
  return { user, session: await createSession(user.id, req) };
}

// ── Staff ──────────────────────────────────────────────────────────────────
function cleanRoles(roles, actor) {
  const r = [...new Set((Array.isArray(roles) ? roles : []).map(String))];
  if (!r.length) throw badRequest('Pick at least one role');
  const bad = r.filter((x) => !STAFF_ROLES.includes(x));
  if (bad.length) throw badRequest(`Unknown role: ${bad.join(', ')}`);
  // Admins can make teachers; only the superadmin can make admins.
  if (r.includes('admin') && !actor.roles.includes('superadmin')) throw forbidden('Only the superadmin can invite admins');
  return r;
}

export async function inviteStaff(actor, { email, roles }) {
  const e = cleanEmail(email);
  const r = cleanRoles(roles, actor);
  const { rows: [existing] } = await query('SELECT * FROM users WHERE email = $1', [e]);
  if (existing) {
    // Already a user (maybe a student): just add the roles.
    await setRoles(actor, existing.id, [...new Set([...existing.roles.filter((x) => x !== 'superadmin'), ...r])]);
    return { email: e, added: true };
  }
  const t = await tx((c) => issueToken(c, { purpose: 'staff', email: e, data: { roles: r }, createdBy: actor.id }));
  await mail.sendStaffInvite(e, t, r, actor.display_name || actor.email);
  await audit(actor.id, 'staff.invite', 'email', e, { roles: r });
  // The link is returned too, so a missing email setup never blocks inviting.
  return { email: e, invited: true, link: `${config.publicUrl}/invite/${t}` };
}

export async function describeStaffInvite(t) {
  const { rows: [tok] } = await query(
    `SELECT email, data FROM email_tokens WHERE token_hash = $1 AND purpose = 'staff' AND used_at IS NULL AND expires_at > now()`,
    [sha256(String(t || ''))],
  );
  if (!tok) throw notFound('This invite link is invalid, already used, or expired — ask for a new one');
  return { email: tok.email, roles: tok.data.roles || [] };
}

export async function acceptStaffInvite(t, { password, displayName }, req) {
  const hash = await hashPassword(checkPassword(password));
  const user = await tx(async (c) => {
    const tok = await takeToken(c, t, 'staff');
    const { rows: exists } = await c.query('SELECT 1 FROM users WHERE email = $1', [tok.email]);
    if (exists.length) throw conflict('That email already has an account — sign in, and ask for the role to be added');
    const roles = (tok.data.roles || []).filter((x) => STAFF_ROLES.includes(x));
    const { rows: [u] } = await c.query(
      `INSERT INTO users (email, password_hash, display_name, roles, email_verified_at)
       VALUES ($1, $2, $3, $4, now()) RETURNING *`,
      [tok.email, hash, cleanName(displayName), roles],
    );
    await useToken(c, tok);
    if (roles.includes('teacher')) {
      await c.query('INSERT INTO teachers (user_id, display_name) VALUES ($1, $2) ON CONFLICT DO NOTHING', [u.id, u.display_name || u.email]);
    }
    await claimPendingGrants(c, u.id, u.email);
    return u;
  });
  return { user, session: await createSession(user.id, req) };
}

export async function setRoles(actor, userId, roles) {
  const r = roles.length ? cleanRoles(roles, actor) : [];
  return tx(async (c) => {
    const { rows: [u] } = await c.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (!u) throw notFound('No such user');
    if (u.roles.includes('superadmin')) throw forbidden('The superadmin’s roles can’t be changed here');
    if (u.roles.includes('admin') && !actor.roles.includes('superadmin')) throw forbidden('Only the superadmin can change an admin');
    const { rows: [out] } = await c.query('UPDATE users SET roles = $2, updated_at = now() WHERE id = $1 RETURNING *', [userId, r]);
    if (r.includes('teacher')) {
      await c.query('INSERT INTO teachers (user_id, display_name) VALUES ($1, $2) ON CONFLICT DO NOTHING', [u.id, u.display_name || u.email]);
    }
    await audit(actor.id, 'staff.roles', 'user', userId, { from: u.roles, to: r }, c);
    return out;
  });
}
