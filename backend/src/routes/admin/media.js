import { Router } from 'express';
import { ah, json, int, uuid } from '../../lib/http.js';
import { query } from '../../db/pool.js';
import { notFound, forbidden } from '../../lib/errors.js';
import { isAdmin } from '../../middleware/session.js';
import { assertCourse } from '../../services/permissions.js';
import * as media from '../../services/media.js';

const r = Router();

// Course files: whoever manages the course. Site-wide files (logo, home
// page images): admins only.
async function assertScope(user, courseId) {
  if (courseId) await assertCourse(user, courseId);
  else if (!isAdmin(user)) throw forbidden('Only admins manage site-wide files');
}

const assetParam = ah(async (req, _res, next) => {
  const id = uuid(req.params.id, 'id');
  const { rows: [a] } = await query('SELECT * FROM assets WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!a) throw notFound('No such file');
  await assertScope(req.user, a.course_id);
  req.asset = a;
  next();
});

r.get('/', ah(async (req, res) => {
  const courseId = int(req.query.courseId, 'courseId', { min: 1, optional: true });
  await assertScope(req.user, courseId);
  res.json({ assets: await media.listAssets({ courseId, siteWide: !courseId, kind: req.query.kind || null }) });
}));

r.post('/uploads', json, ah(async (req, res) => {
  const courseId = int(req.body.courseId, 'courseId', { min: 1, optional: true });
  await assertScope(req.user, courseId);
  res.status(201).json(await media.startUpload(req.user, { ...req.body, courseId }));
}));

r.post('/:id/complete', assetParam, json, ah(async (req, res) => res.json(media.describe(await media.completeUpload(req.asset.id, req.body.parts)))));
r.post('/:id/abort', assetParam, ah(async (req, res) => { await media.abortUpload(req.asset.id); res.json({ ok: true }); }));
r.post('/:id/retry', assetParam, ah(async (req, res) => { await media.retryProcessing(req.asset.id); res.json({ ok: true }); }));
r.get('/:id', assetParam, ah(async (req, res) => res.json({ ...media.describe(req.asset), playable: await media.playable(req.asset), usage: await media.usage(req.asset.id) })));
r.put('/:id', assetParam, json, ah(async (req, res) => res.json(await media.renameAsset(req.asset.id, req.body.title))));
r.delete('/:id', assetParam, ah(async (req, res) => { await media.softDelete(req.asset.id); res.json({ ok: true }); }));

// Batch status poll for the upload queue / library while files encode.
r.post('/status', json, ah(async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).slice(0, 200).map((x) => uuid(x, 'id'));
  const { rows } = await query('SELECT id, status, error, course_id FROM assets WHERE id = ANY($1::uuid[])', [ids]);
  res.json({ assets: rows });
}));

export default r;
