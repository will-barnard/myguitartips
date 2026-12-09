<script setup>
// Give digital access to people who already own a book (bought on Amazon,
// at a show, before the site existed). Paste emails — a column from a
// spreadsheet works — pick the course(s), done.
import { ref, onMounted, watch } from 'vue';
import { get, post, fmtDate } from '../api.js';

const courses = ref([]);
const form = ref({ emails: '', courseIds: [], note: '', notify: true });
const result = ref(null);
const error = ref('');
const busy = ref(false);
const list = ref([]);
const filterCourse = ref('');
const q = ref('');

async function loadList() {
  const qs = new URLSearchParams({ ...(filterCourse.value ? { courseId: filterCourse.value } : {}), ...(q.value ? { q: q.value } : {}) });
  list.value = (await get(`/admin/grants?${qs}`)).grants;
}
onMounted(async () => {
  courses.value = (await get('/admin/courses')).courses;
  if (courses.value.length === 1) form.value.courseIds = [courses.value[0].id];
  await loadList();
});
let t;
watch([filterCourse, q], () => { clearTimeout(t); t = setTimeout(loadList, 250); });

async function submit() {
  error.value = ''; result.value = null; busy.value = true;
  try {
    result.value = await post('/admin/grants', form.value);
    form.value.emails = '';
    await loadList();
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}
async function revoke(g) {
  if (!confirm(`Remove ${g.email}’s access to ${courseTitle(g.course_id)}?`)) return;
  try { await post('/admin/grants/revoke', { type: g.type, id: g.id }); await loadList(); } catch (e) { error.value = e.message; }
}
async function resend(g) {
  try {
    const r = await post(`/admin/grants/pending/${g.id}/resend`);
    if (r.emailed) alert(`Sent a fresh link to ${g.email}.`);
    else prompt(`Email didn’t send (${r.emailError}). Copy this link and send it yourself:`, r.link);
  } catch (e) { error.value = e.message; }
}
const courseTitle = (id) => courses.value.find((c) => c.id === id)?.title || `#${id}`;
const copy = (s) => navigator.clipboard?.writeText(s);
const statusText = { granted: 'Added to their account', pending: 'Invite sent — waiting for them to claim', already: 'Already had it' };
</script>

<template>
  <div class="admin-page">
    <h1>Give access</h1>
    <p class="muted">For people who already bought the book somewhere else. If they have an account, the lessons appear right away; if not, they get an email with a link to set a password and start.</p>
    <div v-if="error" class="alert error">{{ error }}</div>

    <form class="panel" @submit.prevent="submit">
      <div class="two-col">
        <div class="field">
          <label>Email addresses</label>
          <textarea v-model="form.emails" rows="6" placeholder="one@example.com&#10;two@example.com, three@example.com" required />
          <p class="hint">One per line, or separated by commas. Pasting a column from a spreadsheet works.</p>
        </div>
        <div>
          <div class="field">
            <label>Course(s)</label>
            <label v-for="c in courses" :key="c.id" class="check"><input v-model="form.courseIds" type="checkbox" :value="c.id" /> {{ c.title }} <span class="status" :class="c.status">{{ c.status }}</span></label>
          </div>
          <div class="field"><label>Note (optional, only staff see it)</label><input v-model="form.note" type="text" placeholder="e.g. Amazon order, March 2026" /></div>
          <label class="check"><input v-model="form.notify" type="checkbox" /> Email them</label>
          <p class="hint">Untick to get the links back here and send them yourself.</p>
        </div>
      </div>
      <button class="btn primary" :disabled="busy || !form.courseIds.length">{{ busy ? 'Working…' : 'Give access' }}</button>
    </form>

    <div v-if="result" class="panel">
      <h2>Done: {{ result.summary.granted }} added · {{ result.summary.pending }} invited · {{ result.summary.already }} already had it</h2>
      <p v-if="result.rejected.length" class="alert warn small">Didn’t look like emails, skipped: {{ result.rejected.join(', ') }}</p>
      <table class="grid">
        <tbody>
          <tr v-for="r in result.results" :key="r.email">
            <td>{{ r.email }}</td>
            <td><span class="status" :class="r.status">{{ statusText[r.status] }}</span></td>
            <td class="small">
              <span v-if="r.emailed === false" style="color:#a1162b">Email failed: {{ r.emailError }}</span>
              <span v-if="r.link"><button class="btn small" @click="copy(r.link)">Copy link</button></span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="panel">
      <div class="toolbar">
        <h2 style="margin:0">Who has access</h2>
        <span class="spacer" />
        <select v-model="filterCourse" style="width:auto"><option value="">All courses</option><option v-for="c in courses" :key="c.id" :value="c.id">{{ c.title }}</option></select>
        <input v-model="q" type="search" placeholder="Search email" style="width:220px" />
      </div>
      <p v-if="!list.length" class="empty-state">Nobody yet.</p>
      <table v-else class="grid">
        <thead><tr><th>Email</th><th>Course</th><th>How</th><th>When</th><th>Status</th><th></th></tr></thead>
        <tbody>
          <tr v-for="g in list" :key="`${g.type}${g.id}`">
            <td>{{ g.email }}</td>
            <td class="small">{{ courseTitle(g.course_id) }}</td>
            <td class="small">{{ g.source === 'purchase' ? 'Bought it' : 'Given' }}<span v-if="g.note" class="muted"> · {{ g.note }}</span><div v-if="g.granted_by_email" class="muted">by {{ g.granted_by_email }}</div></td>
            <td class="small">{{ fmtDate(g.created_at) }}</td>
            <td>
              <span v-if="g.revoked_at" class="status revoked">removed</span>
              <span v-else-if="g.type === 'pending'" class="status pending">not claimed yet</span>
              <span v-else class="status active">active</span>
            </td>
            <td><div class="row nowrap">
              <button v-if="g.type === 'pending' && !g.revoked_at" class="btn small" @click="resend(g)">Resend</button>
              <button v-if="!g.revoked_at" class="btn small ghost" @click="revoke(g)">Remove</button>
            </div></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
