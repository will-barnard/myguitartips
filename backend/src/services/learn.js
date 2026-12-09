// What students and visitors see. Reads only published snapshots (or the
// live draft, for staff previewing), and resolves media to URLs per request.
import { query } from '../db/pool.js';
import { forbidden, notFound } from '../lib/errors.js';
import { plainText } from './richtext.js';
import { blockRefs, isPlayable } from './blocks.js';
import { playableMap, pdfDownloadUrl } from './media.js';
import { hasAccess } from './grants.js';
import { canManageCourse } from './permissions.js';
import { draftSnapshot } from './courses.js';

async function productsFor(courseIds) {
  if (!courseIds.length) return {};
  const { rows } = await query(
    `SELECT p.id, p.slug, p.kind, p.title, p.description, p.price_cents, p.compare_at_cents, p.currency,
            p.stock_on_hand, array_agg(pc.course_id) AS course_ids
     FROM products p JOIN product_courses pc ON pc.product_id = p.id
     WHERE p.status = 'active' AND p.id IN (SELECT product_id FROM product_courses WHERE course_id = ANY($1::bigint[]))
     GROUP BY p.id ORDER BY p.sort, p.price_cents`,
    [courseIds],
  );
  const by = {};
  for (const p of rows) {
    const out = {
      id: p.id, slug: p.slug, kind: p.kind, title: p.title, description: p.description,
      priceCents: p.price_cents, compareAtCents: p.compare_at_cents, currency: p.currency,
      inStock: p.kind !== 'physical_book' || p.stock_on_hand > 0, courseIds: p.course_ids,
    };
    for (const id of p.course_ids) (by[id] ||= []).push(out);
  }
  return by;
}

const counts = (snap) => {
  const blocks = snap.chapters.flatMap((c) => c.blocks);
  return { chapters: snap.chapters.length, drills: blocks.filter((b) => b.type === 'drill').length, videos: blocks.filter(isPlayable).length };
};

export async function catalog() {
  const { rows } = await query(`SELECT id, published_snapshot AS s FROM courses WHERE status = 'published' ORDER BY sort, id`);
  const products = await productsFor(rows.map((r) => r.id));
  const media = await playableMap(rows.flatMap((r) => [r.s.coverAssetId]));
  return rows.map(({ id, s }) => ({
    id, slug: s.slug, title: s.title, subtitle: s.subtitle, accent: s.accent, blurb: plainText(s.summary, 220),
    teachers: s.teachers.map((t) => t.name), cover: media[s.coverAssetId] || null, counts: counts(s),
    products: products[id] || [],
  }));
}

async function courseRow(slug) {
  const { rows: [c] } = await query('SELECT id, slug, status, published_snapshot FROM courses WHERE slug = $1', [slug]);
  return c;
}

// Sales page: outline of every chapter, full content only for preview chapters.
export async function coursePage(slug, user) {
  const c = await courseRow(slug);
  const canEdit = c && user ? await canManageCourse(user, c.id) : false;
  if (!c || (!c.published_snapshot && !canEdit) || (c.status === 'draft' && !canEdit)) throw notFound('No such course');
  const s = c.published_snapshot || (await draftSnapshot(c.id));
  const owned = await hasAccess(user, c.id);
  // Archived: off sale and out of the catalog, but owners can still find it.
  if (c.status === 'archived' && !owned && !canEdit) throw notFound('No such course');
  const previewBlocks = s.chapters.filter((ch) => ch.isPreview).flatMap((ch) => ch.blocks);
  const media = await playableMap([s.coverAssetId, s.promoVideoAssetId, ...blockRefs(previewBlocks)]);
  return {
    id: c.id, slug: s.slug, title: s.title, subtitle: s.subtitle, summary: s.summary, accent: s.accent,
    teachers: s.teachers, status: c.status, owned, canEdit, counts: counts(s),
    cover: media[s.coverAssetId] || null, promo: media[s.promoVideoAssetId] || null,
    chapters: s.chapters.map((ch) => ({
      id: ch.id, title: ch.title, summary: ch.summary, isPreview: ch.isPreview,
      outline: ch.blocks.map((b) => ({ type: b.type, title: b.data.title || b.data.heading || '' })),
      ...(ch.isPreview ? { blocks: ch.blocks } : {}),
    })),
    media,
    products: (await productsFor([c.id]))[c.id] || [],
  };
}

// The course itself. Owners get the published version; staff who can edit
// it may ask for the live draft ("preview as student").
export async function courseContent(slug, user, { draft = false } = {}) {
  const c = await courseRow(slug);
  if (!c) throw notFound('No such course');
  const canEdit = await canManageCourse(user, c.id);
  if (!canEdit && !(await hasAccess(user, c.id))) throw forbidden('You don’t own this course yet');
  if (!canEdit && c.status === 'draft') throw notFound('No such course');
  const s = draft && canEdit ? await draftSnapshot(c.id) : c.published_snapshot || (canEdit ? await draftSnapshot(c.id) : null);
  if (!s) throw notFound('This course isn’t published yet');
  const media = await playableMap(s.chapters.flatMap((ch) => blockRefs(ch.blocks)));
  const { rows: done } = await query('SELECT block_id FROM progress WHERE user_id = $1 AND course_id = $2', [user.id, c.id]);
  return {
    id: c.id, slug: s.slug, title: s.title, subtitle: s.subtitle, accent: s.accent, teachers: s.teachers,
    hasPdf: s.hasPdf, isDraftPreview: Boolean(draft && canEdit), chapters: s.chapters, media,
    completed: done.map((r) => r.block_id),
    // Presigned URLs in `media` expire; the player refetches after this.
    mediaExpiresAt: new Date(Date.now() + 2.5 * 3600e3).toISOString(),
  };
}

export async function setProgress(user, slug, blockId, done) {
  const c = await courseRow(slug);
  if (!c) throw notFound('No such course');
  if (!(await hasAccess(user, c.id)) && !(await canManageCourse(user, c.id))) throw forbidden('You don’t own this course yet');
  if (done) {
    await query(`INSERT INTO progress (user_id, course_id, block_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [user.id, c.id, blockId]);
  } else {
    await query('DELETE FROM progress WHERE user_id = $1 AND block_id = $2', [user.id, blockId]);
  }
  return { done: Boolean(done) };
}

export async function pdfLink(slug, user) {
  const { rows: [c] } = await query('SELECT id, slug, title, pdf_asset_id FROM courses WHERE slug = $1', [slug]);
  if (!c) throw notFound('No such course');
  if (!(await hasAccess(user, c.id)) && !(await canManageCourse(user, c.id))) throw forbidden('You don’t own this course yet');
  if (!c.pdf_asset_id) throw notFound('This course has no PDF yet');
  return pdfDownloadUrl(c.pdf_asset_id, `${c.slug}.pdf`);
}

export async function myCourses(user) {
  const { rows } = await query(
    `SELECT c.id, c.published_snapshot AS s, c.status,
            (SELECT count(*)::int FROM progress p WHERE p.user_id = $1 AND p.course_id = c.id) AS done
     FROM courses c
     WHERE c.status <> 'draft' AND c.published_snapshot IS NOT NULL AND EXISTS (
       SELECT 1 FROM entitlements e WHERE e.user_id = $1 AND e.course_id = c.id AND e.revoked_at IS NULL
         AND (e.expires_at IS NULL OR e.expires_at > now()))
     ORDER BY c.sort, c.id`,
    [user.id],
  );
  const media = await playableMap(rows.map((r) => r.s.coverAssetId));
  return rows.map(({ id, s, done }) => {
    const n = counts(s);
    const trackable = s.chapters.flatMap((ch) => ch.blocks).filter((b) => b.type === 'drill').length;
    return { id, slug: s.slug, title: s.title, subtitle: s.subtitle, accent: s.accent, cover: media[s.coverAssetId] || null, counts: n, done, total: trackable };
  });
}

// ── Site pages & news ──────────────────────────────────────────────────────
export async function page(kind, slug) {
  const { rows: [p] } = await query(
    `SELECT kind, slug, title, excerpt, body, published_at FROM pages WHERE kind = $1 AND slug = $2 AND status = 'published'`, [kind, slug]);
  if (!p) throw notFound('Page not found');
  return p;
}

export async function news(limit = 20) {
  const { rows } = await query(
    `SELECT slug, title, excerpt, published_at FROM pages WHERE kind = 'news' AND status = 'published'
     ORDER BY published_at DESC LIMIT $1`, [limit]);
  return rows;
}

// Which footer pages exist (published) — the footer hides the rest.
export async function publishedPages() {
  const { rows } = await query(`SELECT slug, title FROM pages WHERE kind = 'page' AND status = 'published' ORDER BY id`);
  return rows;
}
