<script setup>
// Per-course file library with drag-and-drop bulk upload. Drop the whole
// folder of drill clips; file names become titles.
import { ref, watch, onMounted } from 'vue';
import { get, put, post, del, fmtBytes, fmtDuration, fmtDate } from '../api.js';
import { useAuth } from '../stores/auth.js';
import { useUploads, ACCEPT } from './uploads.js';

const auth = useAuth();
const uploads = useUploads();
const courses = ref([]);
const courseId = ref(null);
const visibility = ref('private');
const assets = ref([]);
const kind = ref('');
const error = ref('');
const over = ref(false);

async function load() {
  error.value = '';
  if (!courseId.value && !auth.isAdmin) { assets.value = []; return; }
  const qs = new URLSearchParams({ ...(courseId.value ? { courseId: courseId.value } : {}), ...(kind.value ? { kind: kind.value } : {}) });
  try { assets.value = (await get(`/admin/media?${qs}`)).assets; } catch (e) { error.value = e.message; }
}
onMounted(async () => {
  courses.value = (await get('/admin/courses')).courses;
  courseId.value = courses.value[0]?.id || null;
});
watch([courseId, kind], load);
watch(() => uploads.version, load);

function addFiles(list) {
  const files = [...list].filter((f) => /^(video\/|image\/(jpeg|png|webp)$|application\/pdf$)/.test(f.type));
  const skipped = list.length - files.length;
  if (skipped) error.value = `Skipped ${skipped} file(s) that aren’t video, JPEG/PNG/WebP or PDF.`;
  if (files.some((f) => f.type === 'application/pdf') && visibility.value === 'public') {
    error.value = 'PDFs are course material — switch to “Course material” to upload them.';
    return;
  }
  uploads.add(files, { courseId: courseId.value, visibility: visibility.value });
}
function onDrop(e) { over.value = false; addFiles(e.dataTransfer.files); }
function onPick(e) { addFiles(e.target.files); e.target.value = ''; }

async function rename(a) {
  const t = prompt('Title', a.title);
  if (t == null) return;
  try { Object.assign(a, await put(`/admin/media/${a.id}`, { title: t })); } catch (e) { error.value = e.message; }
}
async function remove(a) {
  if (!confirm(`Delete “${a.title}”? It can be recovered for 30 days by asking Will.`)) return;
  try { await del(`/admin/media/${a.id}`); await load(); } catch (e) { error.value = e.message; }
}
async function retry(a) {
  try { await post(`/admin/media/${a.id}/retry`); a.status = 'processing'; uploads.items.push({ key: `r${a.id}`, name: a.title, bytes: a.bytes, status: 'processing', assetId: a.id, progress: 1, error: '' }); uploads.poll(); } catch (e) { error.value = e.message; }
}
</script>

<template>
  <div class="admin-page">
    <h1>Media</h1>
    <div class="toolbar">
      <select v-model="courseId" style="width:auto">
        <option v-for="c in courses" :key="c.id" :value="c.id">{{ c.title }}</option>
        <option v-if="auth.isAdmin" :value="null">Site-wide (logo, home page)</option>
      </select>
      <select v-model="kind" style="width:auto">
        <option value="">All files</option><option value="video">Videos</option><option value="image">Images</option><option value="pdf">PDFs</option>
      </select>
    </div>
    <div v-if="error" class="alert error">{{ error }}</div>

    <div
      class="drop" :class="{ over }"
      @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="onDrop"
    >
      <p><strong>Drop videos, images or PDFs here</strong> — as many as you like.</p>
      <div class="row" style="justify-content:center">
        <label class="check"><input v-model="visibility" type="radio" value="private" /> Course material (only buyers can see it)</label>
        <label class="check"><input v-model="visibility" type="radio" value="public" /> Public (covers, promo video)</label>
      </div>
      <label class="btn small" style="margin-top:10px">Or choose files<input type="file" multiple :accept="ACCEPT.any" class="sr-only" @change="onPick" /></label>
      <p class="small muted" style="margin-top:10px">Videos are converted to web-friendly 720p and 1080p copies after upload — a 30-second drill takes a few seconds, a long intro a minute or two. Keep your original files: this isn’t a backup.</p>
    </div>

    <p v-if="!assets.length" class="empty-state">No files here yet.</p>
    <table v-else class="grid">
      <thead><tr><th style="width:90px"></th><th>Title</th><th>Kind</th><th>Status</th><th>Size</th><th>Added</th><th></th></tr></thead>
      <tbody>
        <tr v-for="a in assets" :key="a.id">
          <td><img v-if="a.thumb" :src="a.thumb" alt="" class="thumb" /><span v-else class="thumb blank">{{ a.kind }}</span></td>
          <td>
            <strong>{{ a.title }}</strong>
            <div class="small muted">{{ a.filename }}</div>
            <div v-if="a.error" class="small" style="color:#a1162b">{{ a.error }}</div>
          </td>
          <td class="small">{{ a.kind }}<span v-if="a.durationMs"> · {{ fmtDuration(a.durationMs) }}</span><div class="muted">{{ a.visibility }}</div></td>
          <td><span class="status" :class="a.status">{{ a.status }}</span></td>
          <td class="small">{{ fmtBytes(a.bytes) }}</td>
          <td class="small">{{ fmtDate(a.createdAt) }}</td>
          <td><div class="row nowrap">
            <button class="btn small ghost" @click="rename(a)">Rename</button>
            <button v-if="a.status === 'failed'" class="btn small" @click="retry(a)">Retry</button>
            <button class="btn small ghost" @click="remove(a)">Delete</button>
          </div></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.drop { border: 3px dashed var(--ink); border-radius: var(--radius); padding: 26px; text-align: center; background: var(--white); margin-bottom: 22px; }
.drop.over { background: var(--cyan); }
.drop p { margin: 0 0 8px; }
</style>
