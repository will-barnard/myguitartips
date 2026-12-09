// About / Help / legal pages and News posts (staff side).
import { query } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { slugify, str } from '../lib/http.js';
import { cleanDoc, plainText } from './richtext.js';

const REQUIRED = ['about', 'help', 'terms', 'privacy', 'refunds'];

export async function list() {
  const { rows } = await query('SELECT id, kind, slug, title, status, published_at, updated_at FROM pages ORDER BY kind, published_at DESC NULLS FIRST, id');
  return rows.map((r) => ({ ...r, required: r.kind === 'page' && REQUIRED.includes(r.slug) }));
}

export async function get(id) {
  const { rows: [p] } = await query('SELECT * FROM pages WHERE id = $1', [id]);
  if (!p) throw notFound('No such page');
  return p;
}

export async function create(user, { kind, title }) {
  if (!['page', 'news'].includes(kind)) throw badRequest('kind must be page or news');
  const t = str(title, 'Title', { max: 160 });
  let slug = slugify(t) || 'post';
  const { rows: taken } = await query('SELECT 1 FROM pages WHERE kind = $1 AND slug = $2', [kind, slug]);
  if (taken.length) slug = `${slug}-${Date.now().toString(36)}`;
  const { rows: [p] } = await query(
    'INSERT INTO pages (kind, slug, title, created_by) VALUES ($1, $2, $3, $4) RETURNING *', [kind, slug, t, user.id]);
  return p;
}

export async function update(id, body) {
  const p = await get(id);
  const title = body.title !== undefined ? str(body.title, 'Title', { max: 160 }) : p.title;
  const doc = body.body !== undefined ? cleanDoc(body.body) : p.body;
  const status = body.status ?? p.status;
  if (!['draft', 'published'].includes(status)) throw badRequest('status must be draft or published');
  let slug = p.slug;
  if (body.slug !== undefined && body.slug !== p.slug) {
    if (p.kind === 'page' && REQUIRED.includes(p.slug)) throw conflict('This page’s address is fixed — the footer links to it');
    slug = slugify(body.slug);
    if (!slug) throw badRequest('Address can’t be empty');
  }
  const excerpt = body.excerpt !== undefined ? String(body.excerpt || '').trim().slice(0, 300) : (p.excerpt || plainText(doc, 200));
  const { rows: [out] } = await query(
    `UPDATE pages SET title = $2, body = $3, status = $4, slug = $5, excerpt = $6,
            published_at = CASE WHEN $4 = 'published' THEN COALESCE(published_at, now()) ELSE published_at END,
            updated_at = now() WHERE id = $1 RETURNING *`,
    [id, title, doc, status, slug, excerpt],
  ).catch((err) => {
    if (err.code === '23505') throw conflict('Another page already uses that address');
    throw err;
  });
  return out;
}

export async function remove(id) {
  const p = await get(id);
  if (p.kind === 'page' && REQUIRED.includes(p.slug)) throw conflict('This page is required — unpublish it instead');
  await query('DELETE FROM pages WHERE id = $1', [id]);
}
