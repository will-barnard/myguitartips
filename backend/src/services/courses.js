// Course + chapter editing (staff) and the published snapshot students read.
import { query, tx, pool } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { slugify, str, UUID_RE } from '../lib/http.js';
import { cleanDoc } from './richtext.js';
import { cleanBlocks, blockProblems, blockRefs } from './blocks.js';
import { audit } from './audit.js';
import { isAdmin } from '../middleware/session.js';

const ACCENTS = ['cyan', 'green', 'yellow', 'pink'];

async function uniqueSlug(c, base, exceptId = null) {
  const root = slugify(base) || 'course';
  for (let i = 0; i < 50; i++) {
    const s = i ? `${root}-${i + 1}` : root;
    const { rows } = await c.query('SELECT 1 FROM courses WHERE slug = $1 AND id <> COALESCE($2, 0)', [s, exceptId]);
    if (!rows.length) return s;
  }
  throw conflict('Could not find a free URL for that title');
}

const touch = (c, courseId) => c.query('UPDATE courses SET draft_changed_at = now(), updated_at = now() WHERE id = $1', [courseId]);

export async function listForStaff(user) {
  const { rows } = await query(
    `SELECT c.id, c.slug, c.title, c.subtitle, c.accent, c.status, c.published_at, c.draft_changed_at, c.sort,
            (SELECT count(*)::int FROM chapters WHERE course_id = c.id) AS chapter_count,
            (SELECT count(*)::int FROM entitlements WHERE course_id = c.id AND revoked_at IS NULL) AS student_count,
            COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', COALESCE(t.display_name, u.display_name, u.email)))
                      FROM course_teachers ct JOIN users u ON u.id = ct.user_id LEFT JOIN teachers t ON t.user_id = u.id
                      WHERE ct.course_id = c.id), '[]') AS teachers
     FROM courses c
     WHERE $1::boolean OR c.id IN (SELECT course_id FROM course_teachers WHERE user_id = $2)
     ORDER BY c.sort, c.id`,
    [isAdmin(user), user.id],
  );
  return rows.map((r) => ({ ...r, hasUnpublishedChanges: r.status !== 'draft' && (!r.published_at || r.draft_changed_at > r.published_at) }));
}

export async function create(user, { title }) {
  const t = str(title, 'Title', { max: 120 });
  return tx(async (c) => {
    const slug = await uniqueSlug(c, t);
    const { rows: [course] } = await c.query(
      `INSERT INTO courses (slug, title, sort) VALUES ($1, $2, (SELECT COALESCE(max(sort), 0) + 1 FROM courses)) RETURNING *`, [slug, t]);
    if (user.roles.includes('teacher')) {
      await c.query('INSERT INTO course_teachers (course_id, user_id) VALUES ($1, $2)', [course.id, user.id]);
    }
    await c.query(`INSERT INTO chapters (course_id, title, position) VALUES ($1, 'Introduction', 0)`, [course.id]);
    await audit(user.id, 'course.create', 'course', course.id, { title: t }, c);
    return course;
  });
}

export async function getForStaff(id) {
  const { rows: [course] } = await query('SELECT * FROM courses WHERE id = $1', [id]);
  if (!course) throw notFound('No such course');
  const [{ rows: chapters }, { rows: teachers }] = await Promise.all([
    query(`SELECT id, title, summary, position, is_preview, jsonb_array_length(blocks) AS block_count,
                  (SELECT count(*)::int FROM jsonb_array_elements(blocks) b WHERE b->>'type' = 'drill') AS drill_count, updated_at
           FROM chapters WHERE course_id = $1 ORDER BY position, updated_at`, [id]),
    query(`SELECT u.id, u.email, COALESCE(t.display_name, u.display_name) AS name
           FROM course_teachers ct JOIN users u ON u.id = ct.user_id LEFT JOIN teachers t ON t.user_id = u.id
           WHERE ct.course_id = $1 ORDER BY u.id`, [id]),
  ]);
  const { published_snapshot: _snap, ...rest } = course;
  return {
    ...rest, chapters, teachers,
    hasUnpublishedChanges: course.status !== 'draft' && (!course.published_at || course.draft_changed_at > course.published_at),
  };
}

async function assertAssetsBelong(c, courseId, ids, kind = null) {
  const list = ids.filter(Boolean);
  if (!list.length) return;
  const { rows } = await c.query(
    `SELECT id, kind, course_id FROM assets WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`, [list]);
  const found = new Map(rows.map((r) => [r.id, r]));
  for (const id of list) {
    const a = found.get(id);
    if (!a) throw badRequest('A file used here no longer exists — pick it again');
    // Site-wide files (course_id null) may be used anywhere; another course's may not.
    if (a.course_id && Number(a.course_id) !== Number(courseId)) throw badRequest('That file belongs to a different course');
    if (kind && a.kind !== kind) throw badRequest(`Expected a ${kind} file`);
  }
}

export async function update(user, id, body) {
  return tx(async (c) => {
    const { rows: [course] } = await c.query('SELECT * FROM courses WHERE id = $1 FOR UPDATE', [id]);
    if (!course) throw notFound('No such course');
    const next = { ...course };
    if (body.title !== undefined) next.title = str(body.title, 'Title', { max: 120 });
    if (body.subtitle !== undefined) next.subtitle = String(body.subtitle || '').trim().slice(0, 200);
    if (body.summary !== undefined) next.summary = cleanDoc(body.summary);
    if (body.accent !== undefined) {
      if (!ACCENTS.includes(body.accent)) throw badRequest(`accent must be one of ${ACCENTS.join(', ')}`);
      next.accent = body.accent;
    }
    if (body.slug !== undefined && body.slug !== course.slug) next.slug = await uniqueSlug(c, body.slug, id);
    for (const [field, kind] of [['coverAssetId', 'image'], ['promoVideoAssetId', 'video'], ['pdfAssetId', 'pdf']]) {
      if (body[field] === undefined) continue;
      const v = body[field] || null;
      if (v && !UUID_RE.test(v)) throw badRequest(`${field} is not a valid id`);
      await assertAssetsBelong(c, id, [v], kind);
      next[field.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)] = v;
    }
    if (body.promoVideoAssetId) {
      // The sales page is public, so its video must be in the public bucket.
      const { rows: [a] } = await c.query('SELECT visibility FROM assets WHERE id = $1', [body.promoVideoAssetId]);
      if (a?.visibility !== 'public') throw badRequest('The promo video must be uploaded as public');
    }
    if (body.coverAssetId) {
      const { rows: [a] } = await c.query('SELECT visibility FROM assets WHERE id = $1', [body.coverAssetId]);
      if (a?.visibility !== 'public') throw badRequest('The cover image must be uploaded as public');
    }
    const { rows: [out] } = await c.query(
      `UPDATE courses SET title = $2, subtitle = $3, summary = $4, accent = $5, slug = $6, cover_asset_id = $7,
              promo_video_asset_id = $8, pdf_asset_id = $9, draft_changed_at = now(), updated_at = now()
       WHERE id = $1 RETURNING id`,
      [id, next.title, next.subtitle, next.summary, next.accent, next.slug, next.cover_asset_id, next.promo_video_asset_id, next.pdf_asset_id],
    );
    if (Array.isArray(body.teacherIds)) {
      if (!isAdmin(user)) throw badRequest('Only admins can change who teaches a course');
      const ids = [...new Set(body.teacherIds.map(Number))];
      const { rows: valid } = await c.query(`SELECT id FROM users WHERE id = ANY($1::bigint[]) AND 'teacher' = ANY(roles)`, [ids]);
      if (valid.length !== ids.length) throw badRequest('Everyone listed must have the teacher role');
      await c.query('DELETE FROM course_teachers WHERE course_id = $1', [id]);
      for (const t of ids) await c.query('INSERT INTO course_teachers (course_id, user_id) VALUES ($1, $2)', [id, t]);
    }
    return out;
  }).then(() => getForStaff(id));
}

export async function reorderCourses(ids) {
  await tx(async (c) => {
    for (const [i, id] of ids.entries()) await c.query('UPDATE courses SET sort = $2 WHERE id = $1', [Number(id), i]);
  });
}

// ── Chapters ───────────────────────────────────────────────────────────────
export async function getChapter(chapterId) {
  const { rows: [ch] } = await query('SELECT * FROM chapters WHERE id = $1', [chapterId]);
  if (!ch) throw notFound('No such chapter');
  return ch;
}

export async function addChapter(courseId, { title }) {
  return tx(async (c) => {
    const { rows: [ch] } = await c.query(
      `INSERT INTO chapters (course_id, title, position)
       VALUES ($1, $2, (SELECT COALESCE(max(position), -1) + 1 FROM chapters WHERE course_id = $1)) RETURNING *`,
      [courseId, str(title, 'Chapter title', { max: 120 })],
    );
    await touch(c, courseId);
    return ch;
  });
}

// Whole-chapter save: the editor sends the full block list every time,
// which keeps ordering and deletes trivially consistent.
export async function saveChapter(chapterId, body) {
  return tx(async (c) => {
    const { rows: [ch] } = await c.query('SELECT * FROM chapters WHERE id = $1 FOR UPDATE', [chapterId]);
    if (!ch) throw notFound('No such chapter');
    // Optimistic concurrency: two people editing one chapter shouldn't silently overwrite each other.
    if (body.updatedAt && new Date(body.updatedAt).getTime() !== new Date(ch.updated_at).getTime()) {
      throw conflict('Someone else saved this chapter since you opened it — reload to see their changes', { code: 'stale' });
    }
    const blocks = body.blocks !== undefined ? cleanBlocks(body.blocks) : ch.blocks;
    await assertAssetsBelong(c, ch.course_id, blockRefs(blocks));
    const { rows: [out] } = await c.query(
      `UPDATE chapters SET title = $2, summary = $3, is_preview = $4, blocks = $5, updated_at = now() WHERE id = $1 RETURNING *`,
      [chapterId,
        body.title !== undefined ? str(body.title, 'Chapter title', { max: 120 }) : ch.title,
        body.summary !== undefined ? String(body.summary || '').trim().slice(0, 500) : ch.summary,
        body.isPreview !== undefined ? Boolean(body.isPreview) : ch.is_preview,
        JSON.stringify(blocks)],
    );
    await touch(c, ch.course_id);
    return out;
  });
}

export async function reorderChapters(courseId, ids) {
  await tx(async (c) => {
    const { rows } = await c.query('SELECT id FROM chapters WHERE course_id = $1', [courseId]);
    const mine = new Set(rows.map((r) => r.id));
    if (ids.length !== mine.size || ids.some((id) => !mine.has(id))) throw badRequest('Send every chapter of this course exactly once');
    for (const [i, id] of ids.entries()) await c.query('UPDATE chapters SET position = $2 WHERE id = $1', [id, i]);
    await touch(c, courseId);
  });
}

export async function deleteChapter(chapterId) {
  await tx(async (c) => {
    const { rows: [ch] } = await c.query('DELETE FROM chapters WHERE id = $1 RETURNING course_id', [chapterId]);
    if (!ch) throw notFound('No such chapter');
    await touch(c, ch.course_id);
  });
}

// ── Publishing ─────────────────────────────────────────────────────────────
// The snapshot is everything a student page renders, except media URLs
// (resolved per request, because presigned URLs expire).
async function buildSnapshot(c, courseId) {
  const { rows: [course] } = await c.query('SELECT * FROM courses WHERE id = $1', [courseId]);
  if (!course) throw notFound('No such course');
  const { rows: chapters } = await c.query('SELECT * FROM chapters WHERE course_id = $1 ORDER BY position, updated_at', [courseId]);
  const { rows: teachers } = await c.query(
    `SELECT COALESCE(t.display_name, u.display_name, u.email) AS name, t.bio
     FROM course_teachers ct JOIN users u ON u.id = ct.user_id LEFT JOIN teachers t ON t.user_id = u.id
     WHERE ct.course_id = $1 ORDER BY u.id`, [courseId]);
  return {
    id: course.id, slug: course.slug, title: course.title, subtitle: course.subtitle, summary: course.summary,
    accent: course.accent, coverAssetId: course.cover_asset_id, promoVideoAssetId: course.promo_video_asset_id,
    hasPdf: Boolean(course.pdf_asset_id), teachers,
    chapters: chapters.map((ch) => ({ id: ch.id, title: ch.title, summary: ch.summary, isPreview: ch.is_preview, blocks: ch.blocks })),
  };
}

export async function draftSnapshot(courseId) {
  const client = await pool.connect();
  try { return await buildSnapshot(client, courseId); } finally { client.release(); }
}

// Everything that would make the published course look broken.
export async function publishCheck(courseId) {
  const snap = await draftSnapshot(courseId);
  const problems = [];
  if (!snap.chapters.length) problems.push({ message: 'The course has no chapters' });
  for (const ch of snap.chapters) {
    if (!ch.blocks.length) problems.push({ chapterId: ch.id, message: `“${ch.title}” is empty` });
    for (const p of blockProblems(ch.blocks)) problems.push({ chapterId: ch.id, blockId: p.blockId, message: `“${ch.title}”: ${p.message}` });
  }
  const refs = [...new Set([...snap.chapters.flatMap((ch) => blockRefs(ch.blocks)), snap.coverAssetId, snap.promoVideoAssetId].filter(Boolean))];
  if (refs.length) {
    const { rows } = await query(`SELECT id, title, status, deleted_at FROM assets WHERE id = ANY($1::uuid[])`, [refs]);
    for (const a of rows) {
      if (a.deleted_at) problems.push({ assetId: a.id, message: `“${a.title}” was deleted but is still used` });
      else if (a.status !== 'ready') problems.push({ assetId: a.id, message: `“${a.title}” is still ${a.status === 'failed' ? 'broken (processing failed)' : a.status}` });
    }
  }
  return { problems, snapshot: snap };
}

export async function publish(user, courseId) {
  const { problems, snapshot } = await publishCheck(courseId);
  if (problems.length) throw conflict('Fix these before publishing', { details: problems });
  await tx(async (c) => {
    await c.query(
      `UPDATE courses SET status = 'published', published_snapshot = $2, published_at = now(),
              draft_changed_at = LEAST(draft_changed_at, now()), updated_at = now() WHERE id = $1`,
      [courseId, snapshot],
    );
    await audit(user.id, 'course.publish', 'course', courseId, { chapters: snapshot.chapters.length }, c);
  });
  return getForStaff(courseId);
}

// archived: hidden from the catalog; people who own it keep access.
// draft: only allowed before anyone owns it.
export async function setStatus(user, courseId, status) {
  if (!['archived', 'draft'].includes(status)) throw badRequest('Use publish to publish');
  if (status === 'draft') {
    const { rows } = await query('SELECT 1 FROM entitlements WHERE course_id = $1 AND revoked_at IS NULL LIMIT 1', [courseId]);
    if (rows.length) throw conflict('Students already own this course — archive it instead, so they keep access');
  }
  await query('UPDATE courses SET status = $2, updated_at = now() WHERE id = $1', [courseId, status]);
  await audit(user.id, `course.${status}`, 'course', courseId);
  return getForStaff(courseId);
}

// ── Deleting ───────────────────────────────────────────────────────────────
// Only for courses nobody has: no access (active, revoked or waiting to be
// claimed) and no order that ever included it. Anything a real student has
// touched gets archived instead, so their lessons and our records survive.
export async function deleteBlockers(courseId, c = null) {
  const q = c ? c.query.bind(c) : query;
  const { rows: [b] } = await q(
    `SELECT (SELECT count(*)::int FROM entitlements WHERE course_id = $1) AS access,
            (SELECT count(*)::int FROM pending_grants WHERE course_id = $1 AND claimed_at IS NULL AND revoked_at IS NULL) AS pending,
            (SELECT count(*)::int FROM order_items WHERE $1 = ANY(course_ids)) AS orders`,
    [courseId],
  );
  const reasons = [];
  if (b.access) reasons.push(`${b.access} student${b.access === 1 ? ' has' : 's have'} had access`);
  if (b.pending) reasons.push(`${b.pending} access invite${b.pending === 1 ? ' is' : 's are'} waiting to be claimed`);
  if (b.orders) reasons.push(`it appears in ${b.orders} order${b.orders === 1 ? '' : 's'}`);
  return reasons;
}

export async function remove(user, courseId, { confirmTitle }) {
  return tx(async (c) => {
    const { rows: [course] } = await c.query('SELECT id, title, slug FROM courses WHERE id = $1 FOR UPDATE', [courseId]);
    if (!course) throw notFound('No such course');
    if (String(confirmTitle || '').trim() !== course.title) throw badRequest('Type the course title exactly to confirm');
    const reasons = await deleteBlockers(courseId, c);
    if (reasons.length) throw conflict(`Can’t delete: ${reasons.join('; ')}. Archive it instead.`);
    // Files: soft-delete so the worker purges them from R2 after 30 days
    // (and they stay recoverable until then).
    const { rowCount: files } = await c.query(
      'UPDATE assets SET deleted_at = now(), updated_at = now() WHERE course_id = $1 AND deleted_at IS NULL', [courseId]);
    // Products that unlock only this course go too; bundles just lose it.
    const { rowCount: products } = await c.query(
      `DELETE FROM products WHERE id IN (
         SELECT pc.product_id FROM product_courses pc WHERE pc.course_id = $1
           AND NOT EXISTS (SELECT 1 FROM product_courses o WHERE o.product_id = pc.product_id AND o.course_id <> $1))`,
      [courseId]);
    // Chapters, teachers, product links and progress cascade.
    await c.query('DELETE FROM courses WHERE id = $1', [courseId]);
    await audit(user.id, 'course.delete', 'course', courseId, { title: course.title, slug: course.slug, files, products }, c);
    return { deleted: true, files, products };
  });
}
