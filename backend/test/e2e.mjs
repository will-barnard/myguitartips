// End-to-end smoke test: a running API + worker against an EMPTY database
// and an S3-compatible mock standing in for R2. It walks the whole phase-1
// flow: setup → teacher invite → course → uploads + encoding → chapters →
// publish → products → manual grant → claim → watch → progress → PDF →
// revoke → register/verify → reset.
//
// One way to run it locally (Postgres 16 + ffmpeg + python's moto):
//   moto_server -p 9000 &            # then create buckets mgt-private, mgt-public
//   export DB_HOST=127.0.0.1 R2_ENDPOINT=http://127.0.0.1:9000 R2_ACCESS_KEY_ID=test \
//          R2_SECRET_ACCESS_KEY=test R2_ACCOUNT_ID=x R2_PUBLIC_BASE_URL=http://127.0.0.1:9000/mgt-public
//   node src/server.js > /tmp/api.log 2>&1 &  node src/worker.js &
//   API_LOG=/tmp/api.log node test/e2e.mjs
// API_LOG is read to pick up the verify/reset links the dev mailer prints.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const BASE = process.env.API_URL || 'http://localhost:3001/api';
const LOG = process.env.API_LOG || '/tmp/api.log';
const FIX = process.env.FIXTURES || '/tmp/mgt-fixtures';

// Test media, generated so the repo carries no binaries.
fs.mkdirSync(FIX, { recursive: true });
const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
if (!fs.existsSync(`${FIX}/drill.mp4`)) ff(['-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '3', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', `${FIX}/drill.mp4`]);
if (!fs.existsSync(`${FIX}/portrait.mp4`)) ff(['-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=30', '-t', '2', '-c:v', 'libx264', `${FIX}/portrait.mp4`]);
if (!fs.existsSync(`${FIX}/photo.jpg`)) ff(['-f', 'lavfi', '-i', 'testsrc=size=2400x1600', '-frames:v', '1', `${FIX}/photo.jpg`]);
if (!fs.existsSync(`${FIX}/book.pdf`)) fs.writeFileSync(`${FIX}/book.pdf`, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
class Client {
  constructor(name) { this.name = name; this.cookie = ''; }
  async req(method, path, body, { expect = [200, 201], raw = false } = {}) {
    const res = await fetch(BASE + path, {
      method, redirect: 'manual',
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    if (raw) return res;
    const data = await res.json().catch(() => null);
    const ok = [].concat(expect).includes(res.status);
    if (!ok) throw new Error(`${this.name} ${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
    return data;
  }
  get(p, o) { return this.req('GET', p, null, o); }
  post(p, b, o) { return this.req('POST', p, b || {}, o); }
  put(p, b, o) { return this.req('PUT', p, b || {}, o); }
}

const step = (s) => console.log(`✓ ${s}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function upload(c, file, contentType, { courseId, visibility = 'private' } = {}) {
  const buf = fs.readFileSync(file);
  const start = await c.post('/admin/media/uploads', { filename: file.split('/').pop(), contentType, bytes: buf.length, courseId, visibility });
  const parts = [];
  for (const p of start.parts) {
    const chunk = buf.subarray((p.partNumber - 1) * start.partSize, p.partNumber * start.partSize);
    const res = await fetch(p.url, { method: 'PUT', body: chunk });
    assert.equal(res.status, 200, `part upload ${res.status} ${await res.text()}`);
    parts.push({ partNumber: p.partNumber, etag: res.headers.get('etag') });
  }
  await c.post(`/admin/media/${start.assetId}/complete`, { parts });
  return start.assetId;
}

async function waitReady(c, ids) {
  for (let i = 0; i < 60; i++) {
    const { assets } = await c.post('/admin/media/status', { ids });
    if (assets.every((a) => a.status === 'ready')) return;
    const failed = assets.find((a) => a.status === 'failed');
    if (failed) throw new Error(`processing failed: ${failed.error}`);
    await sleep(1000);
  }
  throw new Error('timed out waiting for media');
}

const admin = new Client('superadmin');
const state = await admin.get('/auth/state');
assert.equal(state.needsSetup, true);
await admin.post('/auth/setup', { email: 'Will@Example.com', password: 'correct-horse-1', displayName: 'Will' });
await admin.post('/auth/setup', { email: 'x@y.com', password: 'correct-horse-1' }, { expect: 409 });
step('setup → superadmin, second setup refused');

// Teacher invite (admin path) and accept.
const inv = await admin.post('/admin/users/invite', { email: 'jake@example.com', roles: ['teacher'] });
const jake = new Client('jake');
const invToken = inv.link.split('/invite/')[1];
assert.deepEqual((await jake.get(`/auth/invite/${invToken}`)).roles, ['teacher']);
await jake.post('/auth/invite', { token: invToken, password: 'jake-password-1', displayName: 'Jake' });
step('teacher invited + accepted');

// Jake creates a course (auto-assigned as teacher); admin creates another Jake can't touch.
const course = await jake.post('/admin/courses', { title: 'Most Useful Triads' });
const other = await admin.post('/admin/courses', { title: 'Fretboard Boosters' });
await jake.get(`/admin/courses/${other.id}`, { expect: 403 });
await jake.put(`/admin/courses/${course.id}`, { subtitle: 'Closed & open triads, 7 etudes', accent: 'yellow' });
step('course create + teacher scoping');

// Media pipeline.
const vid = await upload(jake, `${FIX}/drill.mp4`, 'video/mp4', { courseId: course.id });
const portrait = await upload(jake, `${FIX}/portrait.mp4`, 'video/mp4', { courseId: course.id });
const img = await upload(jake, `${FIX}/photo.jpg`, 'image/jpeg', { courseId: course.id });
const cover = await upload(jake, `${FIX}/photo.jpg`, 'image/jpeg', { courseId: course.id, visibility: 'public' });
const pdf = await upload(jake, `${FIX}/book.pdf`, 'application/pdf', { courseId: course.id });
await upload(jake, `${FIX}/drill.mp4`, 'video/mp4', { courseId: other.id }).then(() => { throw new Error('should 403'); }, (e) => assert.match(e.message, /403/));
await waitReady(jake, [vid, portrait, img, cover, pdf]);
const vInfo = await jake.get(`/admin/media/${vid}`);
assert.deepEqual(vInfo.playable.sources.map((s) => s.tier), [720, 1080]);
assert.ok(vInfo.playable.poster);
const pInfo = await jake.get(`/admin/media/${portrait}`);
assert.deepEqual(pInfo.playable.sources.map((s) => [s.width, s.height]), [[720, 1280]]);
step(`uploads → encode: 1080p source gives ${vInfo.playable.sources.map((s) => s.tier)}, portrait 720x1280 kept at its size`);

// Curriculum.
const full = await jake.get(`/admin/courses/${course.id}`);
const ch1 = full.chapters[0];
const doc = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t, marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }, { type: 'script' }] });
const saved = await jake.put(`/admin/chapters/${ch1.id}`, {
  title: 'Closed triads: group 1', isPreview: true,
  blocks: [
    { type: 'learn', data: { heading: 'What is a triad?', text: doc('Three notes.'), images: [{ asset: img, caption: 'Shape 1' }] } },
    { type: 'drill', data: { title: 'Closed Triad 1-1', video: vid, loop: true, speed: 0.75, bpm: 80 } },
    { type: 'tip', data: { tone: 'tip', text: doc('Use a metronome.') } },
  ],
});
const learnText = saved.blocks[0].data.text;
assert.deepEqual(learnText.content[0].content[0].marks, [{ type: 'bold' }], 'javascript: link stripped');
assert.equal(learnText.content.length, 1, 'unknown node dropped');
await jake.put(`/admin/chapters/${ch1.id}`, { blocks: saved.blocks, updatedAt: '2001-01-01T00:00:00Z' }, { expect: 409 });
const ch2 = await jake.post(`/admin/courses/${course.id}/chapters`, { title: 'Open triads' });
const ch2saved = await jake.put(`/admin/chapters/${ch2.id}`, { blocks: [{ type: 'drill', data: { title: 'Open Triad 1-1' } }, { type: 'video', data: { video: portrait } }] });
let check = await jake.get(`/admin/courses/${course.id}/publish-check`);
assert.ok(check.problems.some((p) => /needs a video/.test(p.message)));
await jake.post(`/admin/courses/${course.id}/publish`, {}, { expect: 409 });
ch2saved.blocks[0].data.video = vid;
await jake.put(`/admin/chapters/${ch2.id}`, { blocks: ch2saved.blocks });
await jake.put(`/admin/courses/${course.id}`, { coverAssetId: cover, pdfAssetId: pdf });
await jake.put(`/admin/courses/${course.id}`, { promoVideoAssetId: vid }, { expect: 400 }); // private video refused for promo
const pub = await jake.post(`/admin/courses/${course.id}/publish`);
assert.equal(pub.status, 'published');
assert.equal(pub.hasUnpublishedChanges, false);
step('chapters, block cleaning, stale-save guard, publish check, publish');

// Product + catalog.
const product = await jake.post('/admin/products', { kind: 'course', title: 'Most Useful Triads — online lessons', priceCents: 2900, courseIds: [course.id], status: 'active' });
await jake.post('/admin/products', { kind: 'bundle', title: 'All three', priceCents: 6900, courseIds: [course.id, other.id] }, { expect: 403 });
const book = await admin.post('/admin/products', { kind: 'physical_book', title: 'Most Useful Triads (paperback)', priceCents: 2400, courseIds: [course.id], status: 'active' });
await admin.put(`/admin/products/${book.id}/stock`, { count: 40 });
const anon = new Client('visitor');
const cat = await anon.get('/site/catalog');
assert.equal(cat.courses.length, 1);
assert.equal(cat.courses[0].products.length, 2);
const page = await anon.get(`/site/courses/${course.slug}`);
assert.equal(page.owned, false);
assert.ok(page.chapters[0].blocks, 'preview chapter has content');
assert.equal(page.chapters[1].blocks, undefined, 'locked chapter has outline only');
assert.ok(page.media[vid]?.sources?.length, 'preview drill playable');
await anon.post('/store/checkout', {}, { expect: 501 });
step('products (teacher bundle across courses refused), catalog, sales page preview, checkout 501');

// Manual grant → claim link → student watches.
const g = await jake.post('/admin/grants', { emails: 'Reader@Example.com, not-an-email@, reader@example.com', courseIds: [course.id], note: 'Amazon buyer', notify: false });
assert.equal(g.summary.pending, 1);
assert.deepEqual(g.rejected, ['not-an-email@']);
const claimToken = g.results[0].link.split('/claim/')[1];
const student = new Client('student');
await student.get(`/learn/courses/${course.slug}`, { expect: 401 });
assert.deepEqual((await student.get(`/auth/claim/${claimToken}`)).courses, ['Most Useful Triads']);
await student.post('/auth/claim', { token: claimToken, password: 'student-pass-1' });
await student.post('/auth/claim', { token: claimToken, password: 'student-pass-1' }, { expect: 404 });
const content = await student.get(`/learn/courses/${course.slug}`);
assert.equal(content.chapters.length, 2);
const src = content.media[vid].sources[0].url;
const vres = await fetch(src, { headers: { range: 'bytes=0-99' } });
assert.ok([200, 206].includes(vres.status), `video fetch ${vres.status}`);
const drillId = content.chapters[0].blocks[1].id;
await student.put(`/learn/courses/${course.slug}/progress/${drillId}`, { done: true });
const mine = await student.get('/learn/mine');
assert.equal(mine.courses[0].done, 1);
const pdfRes = await student.get(`/learn/courses/${course.slug}/pdf`, { raw: true });
assert.equal(pdfRes.status, 302);
assert.equal((await fetch(pdfRes.headers.get('location'))).status, 200);
await student.get('/admin/courses', { expect: 403 });
await student.get(`/learn/courses/${other.slug}`, { expect: [403, 404] });
step('grant → claim link → account → watch (presigned URL works) → progress → PDF');

// Re-grant to a verified user is immediate; revoke cuts access.
const g2 = await admin.post('/admin/grants', { emails: ['reader@example.com'], courseIds: [other.id], notify: false });
assert.equal(g2.results[0].status, 'granted');
const list = await admin.get(`/admin/grants?courseId=${course.id}`);
const ent = list.grants.find((x) => x.email === 'reader@example.com' && x.type === 'entitlement');
await jake.post('/admin/grants/revoke', { type: 'entitlement', id: ent.id });
await student.get(`/learn/courses/${course.slug}`, { expect: 403 });
step('immediate grant for verified user; revoke removes access');

// Register → verify via emailed token (dev log) → pending grant claimed.
await jake.post('/admin/grants', { emails: 'newbie@example.com', courseIds: [course.id], notify: false });
const newbie = new Client('newbie');
await newbie.post('/auth/register', { email: 'newbie@example.com', password: 'newbie-pass-1' });
await newbie.get(`/learn/courses/${course.slug}`, { expect: 403 });
await sleep(300);
const log = fs.readFileSync(LOG, 'utf8');
const vt = [...log.matchAll(/\/verify\/([\w-]+)/g)].pop()[1];
await anon.post('/auth/verify', { token: vt });
await newbie.get(`/learn/courses/${course.slug}`);
step('register → verify email → pending grant attaches (not before)');

// Forgot/reset.
await anon.post('/auth/forgot', { email: 'newbie@example.com' });
await sleep(300);
const rt = [...fs.readFileSync(LOG, 'utf8').matchAll(/\/reset\/([\w-]+)/g)].pop()[1];
await anon.post('/auth/reset', { token: rt, password: 'brand-new-pass-2' });
await newbie.get('/learn/mine', { expect: 401 }); // other sessions signed out
await new Client('n2').post('/auth/login', { email: 'newbie@example.com', password: 'brand-new-pass-2' });
step('password reset signs out other sessions');

// Media delete guard + staff draft preview.
await jake.req('DELETE', `/admin/media/${vid}`, null, { expect: 409 });
const prev = await jake.get(`/learn/courses/${course.slug}?draft=1`);
assert.equal(prev.isDraftPreview, true);
const sys = await admin.get('/admin/system');
assert.equal(sys.checks.storage.ok, true);
await jake.get('/admin/users', { expect: 403 });
await admin.post('/admin/orders/1/ship', {}, { expect: 501 });
step('delete guard on published media, draft preview, system checks, phase-3 seam');

console.log('\nALL PASSED');
process.exit(0);
