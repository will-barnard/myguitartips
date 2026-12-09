// The manual access tool: give digital access to people who bought the
// book somewhere else (Amazon, in person, before the site existed).
import { Router } from 'express';
import { ah, json, int } from '../../lib/http.js';
import * as grants from '../../services/grants.js';

const r = Router();
r.get('/', ah(async (req, res) => {
  res.json({ grants: await grants.list(req.user, { courseId: req.query.courseId, q: req.query.q }) });
}));
r.post('/', json, ah(async (req, res) => res.json(await grants.grant(req.user, req.body))));
r.post('/revoke', json, ah(async (req, res) => {
  res.json(await grants.revoke(req.user, { type: req.body.type, id: int(req.body.id, 'id', { min: 1 }) }));
}));
r.post('/pending/:id/resend', ah(async (req, res) => res.json(await grants.resendClaim(req.user, int(req.params.id, 'id', { min: 1 })))));
export default r;
