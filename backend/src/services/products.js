// Products: what can be bought and what each unlocks. Teachers set prices
// on products that only unlock their own courses; bundles spanning teachers
// are admin-only. Checkout itself is phase 2 (routes/store.js → 501).
import { query, tx } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { slugify, str, int } from '../lib/http.js';
import { assertCourses } from './permissions.js';
import { audit } from './audit.js';
import { isAdmin } from '../middleware/session.js';

const KINDS = ['course', 'digital_book', 'physical_book', 'bundle'];

export async function list(user) {
  const { rows } = await query(
    `SELECT p.*, COALESCE(array_agg(pc.course_id) FILTER (WHERE pc.course_id IS NOT NULL), '{}') AS course_ids
     FROM products p LEFT JOIN product_courses pc ON pc.product_id = p.id
     GROUP BY p.id ORDER BY p.sort, p.id`);
  if (isAdmin(user)) return rows;
  const { rows: mine } = await query('SELECT course_id FROM course_teachers WHERE user_id = $1', [user.id]);
  const set = new Set(mine.map((r) => r.course_id));
  return rows.filter((p) => p.course_ids.some((id) => set.has(id)))
    .map((p) => ({ ...p, readOnly: !p.course_ids.every((id) => set.has(id)) }));
}

function clean(body, existing = {}) {
  const kind = body.kind ?? existing.kind;
  if (!KINDS.includes(kind)) throw badRequest(`kind must be one of ${KINDS.join(', ')}`);
  const out = {
    kind,
    title: body.title !== undefined ? str(body.title, 'Title', { max: 140 }) : existing.title,
    description: body.description !== undefined ? String(body.description || '').trim().slice(0, 2000) : existing.description ?? '',
    price_cents: body.priceCents !== undefined ? int(body.priceCents, 'Price', { min: 0, max: 1_000_000 }) : existing.price_cents,
    compare_at_cents: body.compareAtCents !== undefined ? int(body.compareAtCents, 'Compare-at price', { min: 0, max: 1_000_000, optional: true }) : existing.compare_at_cents ?? null,
    status: body.status ?? existing.status ?? 'draft',
    low_stock_at: body.lowStockAt !== undefined ? int(body.lowStockAt, 'Low-stock alert', { min: 0, max: 100000, optional: true }) : existing.low_stock_at ?? null,
    weight_oz: body.weightOz !== undefined ? (body.weightOz === '' || body.weightOz == null ? null : Number(body.weightOz)) : existing.weight_oz ?? null,
    shipping_profile_id: body.shippingProfileId !== undefined ? (body.shippingProfileId ? Number(body.shippingProfileId) : null) : existing.shipping_profile_id ?? null,
  };
  if (out.price_cents == null) throw badRequest('Price is required');
  if (!['draft', 'active', 'archived'].includes(out.status)) throw badRequest('status must be draft, active or archived');
  if (out.weight_oz != null && !(out.weight_oz > 0)) throw badRequest('Weight must be a positive number of ounces');
  if (kind !== 'physical_book') { out.shipping_profile_id = null; out.weight_oz = null; out.low_stock_at = null; }
  return out;
}

function cleanCourseIds(ids, kind) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))].filter(Number.isInteger);
  if (!list.length) throw badRequest('Choose the course(s) this unlocks');
  if (kind !== 'bundle' && list.length > 1) throw badRequest('Only a bundle can unlock more than one course');
  if (kind === 'bundle' && list.length < 2) throw badRequest('A bundle needs at least two courses');
  return list;
}

export async function create(user, body) {
  const p = clean(body);
  const courseIds = cleanCourseIds(body.courseIds, p.kind);
  await assertCourses(user, courseIds);
  return tx(async (c) => {
    let slug = slugify(body.slug || p.title) || 'product';
    const { rows: taken } = await c.query('SELECT 1 FROM products WHERE slug = $1', [slug]);
    if (taken.length) slug = `${slug}-${Date.now().toString(36)}`;
    const { rows: [row] } = await c.query(
      `INSERT INTO products (slug, kind, title, description, price_cents, compare_at_cents, status, stock_on_hand,
                             low_stock_at, weight_oz, shipping_profile_id, created_by,
                             sort)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, (SELECT COALESCE(max(sort), 0) + 1 FROM products))
       RETURNING *`,
      [slug, p.kind, p.title, p.description, p.price_cents, p.compare_at_cents, p.status,
        p.kind === 'physical_book' ? 0 : null, p.low_stock_at, p.weight_oz, p.shipping_profile_id, user.id],
    );
    for (const id of courseIds) await c.query('INSERT INTO product_courses (product_id, course_id) VALUES ($1, $2)', [row.id, id]);
    await audit(user.id, 'product.create', 'product', row.id, { title: p.title, priceCents: p.price_cents }, c);
    return { ...row, course_ids: courseIds };
  });
}

export async function update(user, id, body) {
  return tx(async (c) => {
    const { rows: [existing] } = await c.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [id]);
    if (!existing) throw notFound('No such product');
    const { rows: cur } = await c.query('SELECT course_id FROM product_courses WHERE product_id = $1', [id]);
    await assertCourses(user, cur.map((r) => r.course_id));
    if (body.kind && body.kind !== existing.kind) throw badRequest('A product’s kind can’t change — make a new product');
    const p = clean(body, existing);
    const { rows: [row] } = await c.query(
      `UPDATE products SET title = $2, description = $3, price_cents = $4, compare_at_cents = $5, status = $6,
              low_stock_at = $7, weight_oz = $8, shipping_profile_id = $9, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, p.title, p.description, p.price_cents, p.compare_at_cents, p.status, p.low_stock_at, p.weight_oz, p.shipping_profile_id],
    );
    let courseIds = cur.map((r) => r.course_id);
    if (body.courseIds !== undefined) {
      courseIds = cleanCourseIds(body.courseIds, existing.kind);
      await assertCourses(user, courseIds);
      await c.query('DELETE FROM product_courses WHERE product_id = $1', [id]);
      for (const cid of courseIds) await c.query('INSERT INTO product_courses (product_id, course_id) VALUES ($1, $2)', [id, cid]);
    }
    if (existing.price_cents !== p.price_cents) {
      await audit(user.id, 'product.price', 'product', id, { from: existing.price_cents, to: p.price_cents }, c);
    }
    return { ...row, course_ids: courseIds };
  });
}

// Physical stock: set the count you physically have; the movement records the difference.
export async function setStock(user, id, { count, note }) {
  const n = int(count, 'Stock count', { min: 0, max: 1_000_000 });
  return tx(async (c) => {
    const { rows: [p] } = await c.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [id]);
    if (!p) throw notFound('No such product');
    if (p.kind !== 'physical_book') throw conflict('Only physical books have stock');
    const { rows: cur } = await c.query('SELECT course_id FROM product_courses WHERE product_id = $1', [id]);
    await assertCourses(user, cur.map((r) => r.course_id));
    const delta = n - p.stock_on_hand;
    if (delta) {
      await c.query(
        `INSERT INTO inventory_movements (product_id, delta, reason, note, user_id) VALUES ($1, $2, $3, $4, $5)`,
        [id, delta, delta > 0 ? 'restock' : 'adjust', String(note || '').slice(0, 300) || null, user.id]);
      await c.query('UPDATE products SET stock_on_hand = $2, updated_at = now() WHERE id = $1', [id, n]);
    }
    return { stockOnHand: n, delta };
  });
}

export async function shippingProfiles() {
  const { rows } = await query('SELECT id, name FROM shipping_profiles ORDER BY id');
  return rows;
}
