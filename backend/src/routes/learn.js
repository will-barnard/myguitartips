import { Router } from 'express';
import { ah, json, uuid } from '../lib/http.js';
import { requireUser } from '../middleware/session.js';
import * as learn from '../services/learn.js';

const r = Router();
r.use(requireUser);
r.get('/mine', ah(async (req, res) => res.json({ courses: await learn.myCourses(req.user) })));
r.get('/courses/:slug', ah(async (req, res) => {
  res.json(await learn.courseContent(req.params.slug, req.user, { draft: req.query.draft === '1' }));
}));
r.put('/courses/:slug/progress/:blockId', json, ah(async (req, res) => {
  res.json(await learn.setProgress(req.user, req.params.slug, uuid(req.params.blockId, 'blockId'), req.body.done !== false));
}));
// Redirect to a 10-minute presigned link; the link itself is never stored.
r.get('/courses/:slug/pdf', ah(async (req, res) => res.redirect(302, await learn.pdfLink(req.params.slug, req.user))));
export default r;
