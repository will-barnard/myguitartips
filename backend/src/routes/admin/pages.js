import { Router } from 'express';
import { ah, json, int } from '../../lib/http.js';
import * as pages from '../../services/pages.js';

const r = Router();
r.get('/', ah(async (_req, res) => res.json({ pages: await pages.list() })));
r.post('/', json, ah(async (req, res) => res.status(201).json(await pages.create(req.user, req.body))));
r.get('/:id', ah(async (req, res) => res.json(await pages.get(int(req.params.id, 'id', { min: 1 })))));
r.put('/:id', json, ah(async (req, res) => res.json(await pages.update(int(req.params.id, 'id', { min: 1 }), req.body))));
r.delete('/:id', ah(async (req, res) => { await pages.remove(int(req.params.id, 'id', { min: 1 })); res.json({ ok: true }); }));
export default r;
