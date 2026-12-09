import { Router } from 'express';
import { ah, json } from '../lib/http.js';
import { limit } from '../lib/ratelimit.js';
import * as auth from '../services/auth.js';
import { setSessionCookie, clearSessionCookie, readCookie, COOKIE, requireUser } from '../middleware/session.js';

const r = Router();
const signedIn = (res, { user, session }, status = 200) => {
  setSessionCookie(res, session);
  res.status(status).json({ user: auth.publicUser(user) });
};

r.get('/state', ah(async (req, res) => {
  res.json({ needsSetup: await auth.needsSetup(), user: auth.publicUser(req.user) });
}));

r.post('/setup', json, ah(async (req, res) => signedIn(res, await auth.setup(req.body, req), 201)));

r.post('/register', json, ah(async (req, res) => {
  limit(`register:${req.ip}`, { max: 10, windowMs: 3600e3 });
  signedIn(res, await auth.register(req.body, req), 201);
}));

r.post('/login', json, ah(async (req, res) => {
  // Per address and per IP: slows guessing one account and spraying many.
  limit(`login:${String(req.body.email || '').toLowerCase()}`, { max: 8, windowMs: 15 * 60e3 });
  limit(`login-ip:${req.ip}`, { max: 40, windowMs: 15 * 60e3 });
  signedIn(res, await auth.login(req.body, req));
}));

r.post('/logout', ah(async (req, res) => {
  await auth.logout(readCookie(req, COOKIE));
  clearSessionCookie(res);
  res.json({ ok: true });
}));

r.post('/verify', json, ah(async (req, res) => res.json(await auth.verifyEmail(req.body.token))));

r.post('/resend-verification', requireUser, ah(async (req, res) => {
  limit(`verify:${req.user.id}`, { max: 5, windowMs: 3600e3 });
  res.json(await auth.resendVerification(req.user));
}));

r.post('/forgot', json, ah(async (req, res) => {
  limit(`forgot:${req.ip}`, { max: 10, windowMs: 3600e3 });
  await auth.requestReset(req.body.email);
  res.json({ ok: true });
}));

r.post('/reset', json, ah(async (req, res) => signedIn(res, await auth.resetPassword(req.body.token, req.body.password, req))));

r.get('/claim/:token', ah(async (req, res) => res.json(await auth.describeClaim(req.params.token))));
r.post('/claim', json, ah(async (req, res) => signedIn(res, await auth.claim(req.body.token, req.body, req))));

r.get('/invite/:token', ah(async (req, res) => res.json(await auth.describeStaffInvite(req.params.token))));
r.post('/invite', json, ah(async (req, res) => signedIn(res, await auth.acceptStaffInvite(req.body.token, req.body, req), 201)));

r.put('/profile', requireUser, json, ah(async (req, res) => {
  res.json({ user: auth.publicUser(await auth.updateProfile(req.user, req.body)) });
}));

r.put('/password', requireUser, json, ah(async (req, res) => {
  limit(`pw:${req.user.id}`, { max: 10, windowMs: 3600e3 });
  await auth.changePassword(req.user, req.body.current, req.body.password);
  res.json({ ok: true });
}));

export default r;
