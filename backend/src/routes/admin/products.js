import { Router } from 'express';
import { ah, json, int } from '../../lib/http.js';
import * as products from '../../services/products.js';

const r = Router();
r.get('/', ah(async (req, res) => res.json({ products: await products.list(req.user), shippingProfiles: await products.shippingProfiles() })));
r.post('/', json, ah(async (req, res) => res.status(201).json(await products.create(req.user, req.body))));
r.put('/:id', json, ah(async (req, res) => res.json(await products.update(req.user, int(req.params.id, 'id', { min: 1 }), req.body))));
r.put('/:id/stock', json, ah(async (req, res) => res.json(await products.setStock(req.user, int(req.params.id, 'id', { min: 1 }), req.body))));
export default r;
