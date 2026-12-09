<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { get, post, put, del, fmtDateTime } from '../api.js';
import { useAuth } from '../stores/auth.js';
import RichEditor from './RichEditor.vue';
import AssetField from './AssetField.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuth();
const id = Number(route.params.id);
const course = ref(null);
const form = ref(null);
const teachers = ref([]);
const msg = ref('');
const error = ref('');
const problems = ref([]);
const newChapter = ref('');
const busy = ref(false);

function fill(c) {
  course.value = c;
  form.value = {
    title: c.title, subtitle: c.subtitle, slug: c.slug, accent: c.accent, summary: c.summary,
    coverAssetId: c.cover_asset_id, promoVideoAssetId: c.promo_video_asset_id, pdfAssetId: c.pdf_asset_id,
    teacherIds: c.teachers.map((t) => t.id),
  };
}
async function load() { fill(await get(`/admin/courses/${id}`)); }
onMounted(async () => {
  await load().catch((e) => { error.value = e.message; });
  if (auth.isAdmin) teachers.value = (await get('/admin/users?staff=1')).users.filter((u) => u.roles.includes('teacher'));
});

async function save() {
  msg.value = ''; error.value = ''; busy.value = true;
  try {
    const body = { ...form.value };
    if (!auth.isAdmin) delete body.teacherIds;
    fill(await put(`/admin/courses/${id}`, body));
    msg.value = 'Saved.';
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}
async function publish() {
  msg.value = ''; error.value = ''; problems.value = [];
  try { fill(await post(`/admin/courses/${id}/publish`)); msg.value = 'Published — students now see this version.'; } catch (e) {
    error.value = e.message; problems.value = e.body?.details || [];
  }
}
async function setStatus(status) {
  if (status === 'archived' && !confirm('Archive this course? It leaves the catalog and can’t be bought; people who own it keep access.')) return;
  try { fill(await post(`/admin/courses/${id}/status`, { status })); } catch (e) { error.value = e.message; }
}
async function addChapter() {
  try {
    const ch = await post(`/admin/courses/${id}/chapters`, { title: newChapter.value });
    newChapter.value = '';
    router.push(`/admin/courses/${id}/chapters/${ch.id}`);
  } catch (e) { error.value = e.message; }
}
async function moveChapter(i, d) {
  const list = [...course.value.chapters];
  [list[i], list[i + d]] = [list[i + d], list[i]];
  course.value.chapters = list;
  await put(`/admin/courses/${id}/chapters/order`, { ids: list.map((c) => c.id) }).catch((e) => { error.value = e.message; });
  await load();
}
async function removeChapter(ch) {
  if (!confirm(`Delete “${ch.title}” and its ${ch.block_count} blocks? Students keep seeing it until you publish again.`)) return;
  await del(`/admin/chapters/${ch.id}`);
  await load();
}
const ACCENTS = [['cyan', 'Cyan (blue book)'], ['yellow', 'Yellow'], ['green', 'Green'], ['pink', 'Pink']];
const statusNote = computed(() => {
  const c = course.value;
  if (!c) return '';
  if (c.status === 'draft') return 'Not visible to anyone but staff yet.';
  if (c.status === 'archived') return 'Hidden from the catalog; owners keep access.';
  return c.hasUnpublishedChanges ? 'You have edits students can’t see yet — publish to release them.' : `Live since ${fmtDateTime(c.published_at)}.`;
});
</script>

<template>
  <div v-if="form" class="admin-page" :data-accent="form.accent">
    <div class="saving-bar">
      <RouterLink to="/admin/courses" class="small">← Courses</RouterLink>
      <strong>{{ course.title }}</strong>
      <span class="status" :class="course.status">{{ course.status }}</span>
      <span class="small muted">{{ statusNote }}</span>
      <span class="spacer" />
      <RouterLink :to="`/lessons/${course.slug}/learn?draft=1`" class="btn small" target="_blank">Preview as student</RouterLink>
      <button class="btn small primary" @click="publish">{{ course.status === 'published' ? 'Publish changes' : 'Publish' }}</button>
    </div>

    <div v-if="msg" class="alert ok">{{ msg }}</div>
    <div v-if="error" class="alert error">
      {{ error }}
      <ul v-if="problems.length"><li v-for="(p, i) in problems" :key="i">
        <RouterLink v-if="p.chapterId" :to="`/admin/courses/${id}/chapters/${p.chapterId}`">{{ p.message }}</RouterLink><span v-else>{{ p.message }}</span>
      </li></ul>
    </div>

    <div class="panel">
      <div class="row"><h2 style="margin:0">Chapters</h2><span class="spacer" /><span class="small muted">The first chapter marked “free preview” shows on the sales page.</span></div>
      <table v-if="course.chapters.length" class="grid" style="margin-top:12px">
        <tbody>
          <tr v-for="(ch, i) in course.chapters" :key="ch.id">
            <td style="width:80px">
              <button class="btn small ghost" :disabled="i === 0" aria-label="Move up" @click="moveChapter(i, -1)">↑</button>
              <button class="btn small ghost" :disabled="i === course.chapters.length - 1" aria-label="Move down" @click="moveChapter(i, 1)">↓</button>
            </td>
            <td>
              <RouterLink :to="`/admin/courses/${id}/chapters/${ch.id}`"><strong>{{ i + 1 }}. {{ ch.title }}</strong></RouterLink>
              <span v-if="ch.is_preview" class="chip accent" style="margin-left:8px">free preview</span>
            </td>
            <td class="small muted">{{ ch.block_count }} blocks · {{ ch.drill_count }} drills</td>
            <td style="width:60px"><button class="btn small ghost" aria-label="Delete chapter" @click="removeChapter(ch)">✕</button></td>
          </tr>
        </tbody>
      </table>
      <form class="toolbar" style="margin:12px 0 0" @submit.prevent="addChapter">
        <input v-model="newChapter" type="text" placeholder="New chapter, e.g. Closed Triads — Group 1" required style="max-width:420px" />
        <button class="btn small">Add chapter</button>
      </form>
    </div>

    <form class="panel" @submit.prevent="save">
      <h2>Course details</h2>
      <div class="two-col">
        <div>
          <div class="field"><label>Title</label><input v-model="form.title" type="text" required /></div>
          <div class="field"><label>Subtitle</label><input v-model="form.subtitle" type="text" placeholder="One line under the title" /></div>
          <div class="field"><label>Web address</label><input v-model="form.slug" type="text" /><p class="hint">myguitartips.org/lessons/{{ form.slug }}</p></div>
          <div class="field">
            <label>Book color</label>
            <div class="row">
              <label v-for="[k, l] in ACCENTS" :key="k" class="check"><input v-model="form.accent" type="radio" :value="k" /> <span class="sw" :data-accent="k" /> {{ l }}</label>
            </div>
          </div>
          <div v-if="auth.isAdmin" class="field">
            <label>Teachers</label>
            <div class="row">
              <label v-for="t in teachers" :key="t.id" class="check"><input v-model="form.teacherIds" type="checkbox" :value="t.id" /> {{ t.display_name || t.email }}</label>
            </div>
            <p v-if="!teachers.length" class="hint">Invite a teacher from People first.</p>
          </div>
        </div>
        <div>
          <div class="field"><label>Cover image (public)</label><AssetField v-model="form.coverAssetId" :course-id="id" kind="image" visibility="public" public-only /></div>
          <div class="field"><label>Promo video (public, optional)</label><AssetField v-model="form.promoVideoAssetId" :course-id="id" kind="video" visibility="public" public-only /><p class="hint">Plays at the top of the sales page for everyone.</p></div>
          <div class="field"><label>Full book PDF (owners only)</label><AssetField v-model="form.pdfAssetId" :course-id="id" kind="pdf" /></div>
        </div>
      </div>
      <div class="field"><label>About this course</label><RichEditor v-model="form.summary" placeholder="What students will learn, who it’s for…" /></div>
      <div class="row">
        <button class="btn primary" :disabled="busy">Save details</button>
        <span class="spacer" />
        <button v-if="course.status === 'published'" type="button" class="btn small danger" @click="setStatus('archived')">Archive</button>
        <RouterLink :to="`/lessons/${course.slug}`" class="btn small" target="_blank">Sales page</RouterLink>
      </div>
    </form>
  </div>
  <div v-else class="admin-page"><div v-if="error" class="alert error">{{ error }}</div><span v-else class="spinner" /></div>
</template>

<style scoped>
.sw { display: inline-block; width: 16px; height: 16px; border: 1.5px solid var(--ink); border-radius: 4px; background: var(--accent); }
</style>
