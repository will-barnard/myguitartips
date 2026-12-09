import { userForToken } from '../services/auth.js';
import { unauthorized, forbidden } from '../lib/errors.js';
import { config, isProd } from '../config.js';

export const COOKIE = 'mgt_session';

export function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

// SameSite=Lax, not Strict: students arrive from email links and a Strict
// cookie would make them look signed out on that first click. Cross-site
// POSTs still don't carry it, and checkOrigin below backs that up.
export function setSessionCookie(res, { token, maxAgeMs }) {
  res.cookie(COOKIE, token, { httpOnly: true, secure: isProd, sameSite: 'lax', maxAge: maxAgeMs, path: '/' });
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

export async function loadUser(req, _res, next) {
  try {
    req.user = await userForToken(readCookie(req, COOKIE));
    next();
  } catch (err) { next(err); }
}

// Defense in depth for state-changing requests: a browser always sends
// Origin on a cross-origin POST/PUT/DELETE, so a mismatch is refused.
export function checkOrigin(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  let host;
  try { host = new URL(origin).host; } catch { return next(forbidden('Bad origin')); }
  const allowed = new Set([String(req.headers.host || ''), new URL(config.publicUrl).host]);
  if (!allowed.has(host)) return next(forbidden('Cross-site request refused'));
  next();
}

export const hasRole = (user, ...roles) => Boolean(user) && (user.roles.includes('superadmin') || roles.some((r) => user.roles.includes(r)));
export const isStaff = (user) => hasRole(user, 'admin', 'teacher');
export const isAdmin = (user) => hasRole(user, 'admin');

export function requireUser(req, _res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

// superadmin passes every role check.
export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (!hasRole(req.user, ...roles)) return next(forbidden());
  next();
};
