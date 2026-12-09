// Runs in the worker container (has ffmpeg). Turns an uploaded original into
// what students actually download:
//   video → H.264/AAC MP4 at 1080p and 720p (only sizes ≤ the source),
//           +faststart so playback starts before the file finishes, and a
//           poster frame. Plain progressive MP4 on purpose: drills are
//           20–30 s, adaptive streaming (HLS) would add machinery for nothing,
//           and <video> gives loop + playback speed for free.
//   image → 1600px and 640px long-side copies (JPEG, or PNG if the source
//           was PNG so logos keep transparency).
// "Height" below means the short side, so phone-shot portrait video gets
// the same treatment as landscape.
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { query } from '../db/pool.js';
import { config } from '../config.js';
import * as r2 from './r2.js';

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${err.trim().split('\n').slice(-3).join(' | ')}`))));
  });
}

export async function probe(file) {
  const out = JSON.parse(await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]));
  const v = out.streams.find((s) => s.codec_type === 'video');
  if (!v) throw Object.assign(new Error('No video stream found — is this really a video?'), { permanent: true });
  let { width, height } = v;
  // Phones store portrait video as landscape + a rotation flag.
  const rot = Math.abs(Number(v.tags?.rotate || v.side_data_list?.find((s) => s.rotation != null)?.rotation || 0));
  if (rot === 90 || rot === 270) [width, height] = [height, width];
  const duration = Number(out.format?.duration || v.duration || 0);
  return { width, height, durationMs: Math.round(duration * 1000), hasAudio: out.streams.some((s) => s.codec_type === 'audio') };
}

// Short side ≤ target, long side follows, both even (H.264 requires it).
function scaleFor(w, h, target) {
  const short = Math.min(w, h);
  const k = Math.min(1, target / short);
  const even = (n) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { width: even(w), height: even(h) };
}

export function videoTargets(w, h) {
  const short = Math.min(w, h);
  const t = [720, 1080].filter((x) => x <= short);
  return t.length ? t : [short]; // tiny source: one copy at its own size
}

async function encodeVideo(src, dst, size, hasAudio) {
  await run('ffmpeg', [
    '-hide_banner', '-y', '-i', src,
    '-vf', `scale=${size.width}:${size.height}:flags=lanczos,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-profile:v', 'high',
    '-g', '48', // keyframe every ~2s so seeking and looping are snappy
    ...(hasAudio ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2'] : ['-an']),
    '-movflags', '+faststart',
    dst,
  ]);
}

async function poster(src, dst, durationMs) {
  const at = Math.min(1, durationMs / 2000).toFixed(2); // 1s in, or the middle of a very short clip
  await run('ffmpeg', ['-hide_banner', '-y', '-ss', at, '-i', src, '-frames:v', '1',
    '-vf', "scale='if(gte(iw,ih),min(1280,iw),-2)':'if(gte(iw,ih),-2,min(1280,ih))'", '-q:v', '3', dst]);
}

async function processVideo(a, dir, src) {
  const info = await probe(src);
  const bucket = r2.bucketFor(a.visibility);
  const renditions = {};
  for (const target of videoTargets(info.width, info.height)) {
    const size = scaleFor(info.width, info.height, target);
    const out = path.join(dir, `${target}.mp4`);
    await encodeVideo(src, out, size, info.hasAudio);
    const key = `renditions/${a.id}/${target}.mp4`;
    const bytes = await r2.uploadFile(bucket, key, out, 'video/mp4');
    renditions[target] = { key, width: size.width, height: size.height, bytes };
    await fs.rm(out, { force: true }); // keep the scratch volume small during long batches
  }
  const p = path.join(dir, 'poster.jpg');
  await poster(src, p, info.durationMs);
  const posterKey = `renditions/${a.id}/poster.jpg`;
  await r2.uploadFile(bucket, posterKey, p, 'image/jpeg');
  return { width: info.width, height: info.height, durationMs: info.durationMs, renditions, posterKey };
}

async function processImage(a, dir, src) {
  const info = JSON.parse(await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', src]));
  const s = info.streams.find((x) => x.codec_type === 'video');
  if (!s) throw Object.assign(new Error('Could not read this image'), { permanent: true });
  const png = a.content_type === 'image/png';
  const ext = png ? 'png' : 'jpg';
  const bucket = r2.bucketFor(a.visibility);
  const renditions = {};
  for (const long of [1600, 640]) {
    const out = path.join(dir, `${long}.${ext}`);
    await run('ffmpeg', ['-hide_banner', '-y', '-i', src,
      '-vf', `scale='if(gte(iw,ih),min(${long},iw),-2)':'if(gte(iw,ih),-2,min(${long},ih))'`,
      ...(png ? [] : ['-q:v', '3']), '-frames:v', '1', out]);
    const key = `renditions/${a.id}/${long}.${ext}`;
    const bytes = await r2.uploadFile(bucket, key, out, png ? 'image/png' : 'image/jpeg');
    renditions[long] = { key, bytes };
  }
  return { width: s.width, height: s.height, durationMs: null, renditions, posterKey: null };
}

export async function processAsset(assetId) {
  const { rows: [a] } = await query('SELECT * FROM assets WHERE id = $1', [assetId]);
  if (!a || a.deleted_at) return { skipped: 'deleted' };
  if (a.status === 'ready') return { skipped: 'already ready' };
  const dir = path.join(config.workDir, a.id);
  await fs.mkdir(dir, { recursive: true });
  try {
    const src = path.join(dir, `original${path.extname(a.filename) || ''}`);
    await r2.downloadTo(r2.bucketFor(a.visibility), a.original_key, src);
    const result = a.kind === 'video' ? await processVideo(a, dir, src) : await processImage(a, dir, src);
    await query(
      `UPDATE assets SET status = 'ready', width = $2, height = $3, duration_ms = $4, renditions = $5,
              poster_key = $6, error = NULL, updated_at = now() WHERE id = $1`,
      [a.id, result.width, result.height, result.durationMs, result.renditions, result.posterKey],
    );
    return { ok: true, renditions: Object.keys(result.renditions) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export async function markFailed(assetId, message) {
  await query(`UPDATE assets SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`, [assetId, String(message).slice(0, 500)]);
}
