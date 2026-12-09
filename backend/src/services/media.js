// Uploads, the media library, and turning asset ids into playable URLs.
//
// Upload flow (big files never touch this server):
//   1. POST /admin/media/uploads      → asset row + R2 multipart + presigned part URLs
//   2. browser PUTs parts straight to R2, collecting each part's ETag
//   3. POST /admin/media/:id/complete → R2 assembles; video/images queue an
//      encode job for the worker, PDFs are ready immediately
//
// Not built: resuming an upload after a page refresh (the parts are
// abandoned and swept after 24h; just upload again).
import crypto from 'node:crypto';
import path from 'node:path';
import { query, tx } from '../db/pool.js';
import { config } from '../config.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import * as r2 from './r2.js';
import { enqueue } from './queue.js';

const KINDS = {
  video: /^video\//,
  image: /^image\/(jpeg|png|webp)$/,
  pdf: /^application\/pdf$/,
};
export const kindFor = (contentType) => Object.keys(KINDS).find((k) => KINDS[k].test(String(contentType))) || null;

const safeName = (f) => path.basename(String(f)).normalize('NFKD').replace(/[^\w.\-]+/g, '-').replace(/-+/g, '-').slice(-120) || 'file';
// "Closed Triads 1-2.mov" → "Closed Triads 1-2" — bulk uploads get usable titles for free.
const titleFrom = (f) => path.basename(String(f)).replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

export async function startUpload(user, { filename, contentType, bytes, courseId = null, visibility = 'private' }) {
  const kind = kindFor(contentType);
  if (!kind) throw badRequest(`${filename}: only video, JPEG/PNG/WebP images and PDFs can be uploaded`);
  const size = Number(bytes);
  if (!Number.isInteger(size) || size <= 0) throw badRequest('File size is missing');
  if (size > config.maxUploadBytes) throw badRequest(`${filename} is larger than ${config.maxUploadBytes / 1024 ** 3} GB`);
  if (!['private', 'public'].includes(visibility)) throw badRequest('visibility must be private or public');
  if (kind === 'pdf' && visibility === 'public') throw badRequest('PDFs are course material — upload them as private');

  const id = crypto.randomUUID();
  const bucket = r2.bucketFor(visibility);
  const key = `originals/${courseId || 'site'}/${id}/${safeName(filename)}`;
  const uploadId = await r2.createMultipart(bucket, key, contentType);
  await query(
    `INSERT INTO assets (id, course_id, kind, visibility, filename, title, content_type, bytes, original_key, upload_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [id, courseId, kind, visibility, String(filename).slice(0, 255), titleFrom(filename), contentType, size, key, uploadId, user.id],
  );
  const partSize = config.uploadPartBytes;
  const count = Math.max(1, Math.ceil(size / partSize));
  const parts = await Promise.all(Array.from({ length: count }, (_, i) =>
    r2.presignPart(bucket, key, uploadId, i + 1).then((url) => ({ partNumber: i + 1, url }))));
  return { assetId: id, kind, partSize, parts };
}

async function getAsset(id) {
  const { rows: [a] } = await query('SELECT * FROM assets WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!a) throw notFound('No such file');
  return a;
}

export async function completeUpload(id, parts) {
  const a = await getAsset(id);
  if (a.status !== 'uploading') throw conflict('This upload is already finished');
  if (!Array.isArray(parts) || !parts.length) throw badRequest('parts are required');
  const clean = parts.map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag || '') }))
    .sort((x, y) => x.partNumber - y.partNumber);
  if (clean.some((p) => !Number.isInteger(p.partNumber) || !p.etag)) {
    throw badRequest('A part is missing its ETag — the bucket’s CORS rule must expose the ETag header (see README)');
  }
  const bucket = r2.bucketFor(a.visibility);
  await r2.completeMultipart(bucket, a.original_key, a.upload_id, clean);
  const h = await r2.head(bucket, a.original_key);
  if (!h) throw conflict('The upload didn’t arrive in storage — try again');
  return tx(async (c) => {
    const ready = a.kind === 'pdf';
    const { rows: [out] } = await c.query(
      `UPDATE assets SET status = $2, bytes = $3, upload_id = NULL, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, ready ? 'ready' : 'processing', h.bytes],
    );
    if (!ready) await enqueue(c, 'media.process', { assetId: id });
    return out;
  });
}

export async function abortUpload(id) {
  const a = await getAsset(id);
  if (a.status === 'uploading' && a.upload_id) await r2.abortMultipart(r2.bucketFor(a.visibility), a.original_key, a.upload_id);
  await query(`UPDATE assets SET deleted_at = now(), upload_id = NULL WHERE id = $1`, [id]);
}

export async function retryProcessing(id) {
  const a = await getAsset(id);
  if (a.status !== 'failed') throw conflict('Only failed files can be retried');
  await tx(async (c) => {
    await c.query(`UPDATE assets SET status = 'processing', error = NULL, updated_at = now() WHERE id = $1`, [id]);
    await enqueue(c, 'media.process', { assetId: id });
  });
}

export async function listAssets({ courseId, kind, siteWide }) {
  const where = ['deleted_at IS NULL'];
  const params = [];
  if (courseId) { params.push(courseId); where.push(`course_id = $${params.length}`); }
  if (siteWide) where.push('course_id IS NULL');
  if (kind) { params.push(kind); where.push(`kind = $${params.length}`); }
  const { rows } = await query(`SELECT * FROM assets WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 500`, params);
  return Promise.all(rows.map(async (a) => ({ ...describe(a), thumb: await thumbUrl(a) })));
}

export async function renameAsset(id, title) {
  const { rows: [a] } = await query(
    'UPDATE assets SET title = $2, updated_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING *', [id, String(title || '').trim().slice(0, 120)]);
  if (!a) throw notFound('No such file');
  return describe(a);
}

// Where is this file used? Deleting something a published lesson plays
// would break it for students, so that's refused.
export async function usage(id) {
  const like = `%${id}%`;
  const [{ rows: chapters }, { rows: courses }, { rows: published }] = await Promise.all([
    query(`SELECT ch.id, ch.title, c.title AS course FROM chapters ch JOIN courses c ON c.id = ch.course_id WHERE ch.blocks::text LIKE $1`, [like]),
    query(`SELECT id, title FROM courses WHERE cover_asset_id = $1 OR promo_video_asset_id = $1 OR pdf_asset_id = $1`, [id]),
    query(`SELECT id, title FROM courses WHERE status <> 'draft' AND published_snapshot::text LIKE $1`, [like]),
  ]);
  return { chapters, courses, published };
}

export async function softDelete(id) {
  await getAsset(id);
  const u = await usage(id);
  if (u.published.length) {
    throw conflict(`Used in the published version of ${u.published.map((c) => c.title).join(', ')} — remove it there and republish first`);
  }
  await query('UPDATE assets SET deleted_at = now(), updated_at = now() WHERE id = $1', [id]);
}

// Housekeeping, run by the worker daily.
export async function sweep() {
  // Uploads abandoned for a day: free the parts R2 is holding.
  const { rows: stale } = await query(
    `SELECT * FROM assets WHERE status = 'uploading' AND created_at < now() - interval '24 hours' AND deleted_at IS NULL`);
  for (const a of stale) {
    if (a.upload_id) await r2.abortMultipart(r2.bucketFor(a.visibility), a.original_key, a.upload_id);
    await query(`UPDATE assets SET deleted_at = now(), upload_id = NULL, error = 'Upload abandoned' WHERE id = $1`, [a.id]);
  }
  // Soft-deleted 30+ days ago: delete the objects for real.
  const { rows: gone } = await query(
    `SELECT * FROM assets WHERE deleted_at < now() - interval '30 days' AND purged_at IS NULL LIMIT 200`);
  for (const a of gone) {
    const keys = [a.original_key, a.poster_key, a.captions_key, ...Object.values(a.renditions || {}).map((r) => r.key)].filter(Boolean);
    await r2.deleteKeys(r2.bucketFor(a.visibility), keys);
    await query('UPDATE assets SET purged_at = now() WHERE id = $1', [a.id]);
  }
  return { abandoned: stale.length, purged: gone.length };
}

// ── URLs ───────────────────────────────────────────────────────────────────
export function describe(a) {
  return {
    id: a.id, kind: a.kind, visibility: a.visibility, status: a.status, title: a.title, filename: a.filename,
    bytes: a.bytes, width: a.width, height: a.height, durationMs: a.duration_ms, error: a.error,
    courseId: a.course_id, createdAt: a.created_at,
  };
}

const urlFor = (a, key, opts) => (a.visibility === 'public' ? r2.publicUrl(key) : r2.presignGet(r2.bucketFor(a.visibility), key, opts));

async function thumbUrl(a) {
  if (a.status !== 'ready' || !r2.r2Configured()) return null;
  if (a.kind === 'video' && a.poster_key) return urlFor(a, a.poster_key);
  if (a.kind === 'image') {
    const small = a.renditions?.['640'] || a.renditions?.['1600'];
    return small ? urlFor(a, small.key) : null;
  }
  return null;
}

// Everything a player needs for one asset. Sources are smallest first;
// `tier` is the short-side target (720/1080), width/height the real frame
// size (a portrait 720 tier is 720×1280). The player picks by screen size.
export async function playable(a) {
  const base = { id: a.id, kind: a.kind, status: a.status, title: a.title, width: a.width, height: a.height, durationMs: a.duration_ms };
  if (a.status !== 'ready') return base;
  if (a.kind === 'video') {
    const sources = await Promise.all(Object.entries(a.renditions || {})
      .sort(([x], [y]) => Number(x) - Number(y))
      .map(async ([tier, r]) => ({ tier: Number(tier), width: r.width, height: r.height, url: await urlFor(a, r.key) })));
    return { ...base, sources, poster: a.poster_key ? await urlFor(a, a.poster_key) : null };
  }
  if (a.kind === 'image') {
    const r = a.renditions || {};
    return {
      ...base,
      url: r['1600'] ? await urlFor(a, r['1600'].key) : await urlFor(a, a.original_key),
      small: r['640'] ? await urlFor(a, r['640'].key) : null,
    };
  }
  return base; // PDFs are only ever handed out by the download endpoint
}

// Resolve many ids at once: { [id]: playable }.
export async function playableMap(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return {};
  const { rows } = await query('SELECT * FROM assets WHERE id = ANY($1::uuid[])', [list]);
  const entries = await Promise.all(rows.map(async (a) => [a.id, await playable(a)]));
  return Object.fromEntries(entries);
}

export async function pdfDownloadUrl(assetId, downloadName) {
  const { rows: [a] } = await query(`SELECT * FROM assets WHERE id = $1 AND kind = 'pdf' AND status = 'ready'`, [assetId]);
  if (!a) throw notFound('This course has no PDF yet');
  return r2.presignGet(r2.bucketFor(a.visibility), a.original_key, { expiresIn: 600, downloadName });
}
