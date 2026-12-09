// ── PHASE 2 SEAM: checkout ────────────────────────────────────────────────
// Not built yet. The plan (port brew-commerce's tested pieces):
//   • POST /checkout validates prices/stock and, in ONE transaction, creates
//     a pending order and reserves physical stock (UPDATE … WHERE stock >= qty)
//   • Stripe Checkout Session on the brothers' account: inline price_data,
//     30-min expiry, pinned API version, US-only shipping address collected
//     only when the cart has a physical book, Stripe Tax product codes
//   • webhook (raw body, signature checked, event id + handling in one
//     transaction): checkout.session.completed → order paid → entitlements
//     for every course in order_items.course_ids (physical books unlock at
//     payment, not shipment); charge.refunded → revoke per refund policy
//   • buyers must be signed in for digital items (access hangs off the account)
// Needs: STRIPE_SECRET_KEY (restricted), STRIPE_PUBLISHABLE_KEY,
// STRIPE_WEBHOOK_SECRET from their account, and the `stripe` dependency.
import { Router } from 'express';
import { notImplemented } from '../lib/errors.js';

const r = Router();
const phase2 = (_req, _res, next) =>
  next(notImplemented('Checkout isn’t open yet — it arrives in phase 2, once Stripe is connected to the site’s account'));

r.post('/checkout', phase2);
r.get('/orders/:id', phase2);
r.post('/webhooks/stripe', phase2);
export default r;
