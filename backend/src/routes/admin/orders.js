// ── PHASE 3 SEAM: fulfillment ─────────────────────────────────────────────
// Reading orders works now (the tables exist, they're just empty until
// checkout ships in phase 2). Not built yet:
//   • mark shipped: carrier + tracking → shipments row, order fulfilled,
//     "your book shipped" email (port services/email.js sendShipped from brew-commerce)
//   • packing slip print view
//   • Pirate Ship CSV export of paid, unshipped orders (name, address, weight)
//   • low-stock alert email when stock_on_hand drops below low_stock_at
//   • shipping rates editor (zones + "Books" profile are seeded in 002)
// Refunds stay in the Stripe dashboard; the charge.refunded webhook syncs.
import { Router } from 'express';
import { ah } from '../../lib/http.js';
import { query } from '../../db/pool.js';
import { notImplemented } from '../../lib/errors.js';

const r = Router();
const phase3 = (what) => (_req, _res, next) => next(notImplemented(`${what} arrives with physical books in phase 3`));

r.get('/', ah(async (req, res) => {
  const status = req.query.status || null;
  const { rows } = await query(
    `SELECT o.id, o.number, o.email, o.status, o.needs_shipping, o.total_cents, o.currency, o.paid_at, o.created_at,
            o.flag, o.livemode
     FROM orders o WHERE archived_at IS NULL AND ($1::text IS NULL OR status = $1)
     ORDER BY created_at DESC LIMIT 200`, [status]);
  res.json({ orders: rows });
}));

r.get('/shipping', ah(async (_req, res) => {
  const [{ rows: zones }, { rows: profiles }, { rows: rates }] = await Promise.all([
    query('SELECT * FROM shipping_zones ORDER BY sort, id'),
    query('SELECT * FROM shipping_profiles ORDER BY id'),
    query('SELECT * FROM shipping_profile_rates'),
  ]);
  res.json({ zones, profiles, rates });
}));

r.put('/shipping/rates', phase3('Editing shipping rates'));
r.post('/:id/ship', phase3('Marking orders shipped'));
r.get('/export/pirateship.csv', phase3('The Pirate Ship export'));
r.get('/:id/packing-slip', phase3('Packing slips'));

export default r;
