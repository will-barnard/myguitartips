<script setup>
// The curriculum builder: a chapter is a list of blocks (Learn, Drill,
// Video, Images, Book pages, Tip). Saved as a whole; publishing the course
// is what students see.
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, onBeforeRouteLeave } from 'vue-router';
import { get, put, fmtDuration } from '../api.js';
import BlockForm from './BlockForm.vue';

const route = useRoute();
const courseId = Number(route.params.id);
const chapter = ref(null);
const course = ref(null);
const types = ref([]);
const saved = ref('');
const msg = ref('');
const error = ref('');
const busy = ref(false);
const collapsed = ref(new Set());
const bulkOpen = ref(false);
const videos = ref([]);
const bulkPick = ref([]);

const EMPTY = {
  learn: () => ({ heading: '', text: null, images: [] }),
  drill: () => ({ title: '', video: null, text: null, loop: true, speed: 1, bpm: null }),
  video: () => ({ title: '', video: null, caption: '' }),
  image: () => ({ images: [] }),
  bookref: () => ({ pages: '', note: '' }),
  tip: () => ({ tone: 'tip', text: null }),
};
const HELP = {
  learn: 'Explanation with optional pictures',
  drill: 'A clip to practise with: loops, speed control, “mark done”',
  video: 'A plain video, e.g. the introduction',
  image: 'Pictures: chord charts, diagrams',
  bookref: 'Points to pages in the book/PDF',
  tip: 'A highlighted tip or warning',
};

const snapshot = () => JSON.stringify({ t: chapter.value.title, s: chapter.value.summary, p: chapter.value.is_preview, b: chapter.value.blocks });
const dirty = computed(() => chapter.value && snapshot() !== saved.value);

async function load() {
  const [ch, c, t] = await Promise.all([
    get(`/admin/chapters/${route.params.chapterId}`), get(`/admin/courses/${courseId}`), get('/admin/block-types'),
  ]);
  // Fill in any fields an older block is missing so the forms have something to bind to.
  ch.blocks = ch.blocks.map((b) => ({ ...b, data: { ...EMPTY[b.type]?.(), ...b.data } }));
  chapter.value = ch;
  course.value = c;
  types.value = t.types;
  saved.value = snapshot();
}
onMounted(() => load().catch((e) => { error.value = e.message; }));

async function save() {
  if (busy.value) return;
  msg.value = ''; error.value = ''; busy.value = true;
  try {
    const out = await put(`/admin/chapters/${chapter.value.id}`, {
      title: chapter.value.title, summary: chapter.value.summary, isPreview: chapter.value.is_preview,
      blocks: chapter.value.blocks, updatedAt: chapter.value.updated_at,
    });
    out.blocks = out.blocks.map((b) => ({ ...b, data: { ...EMPTY[b.type]?.(), ...b.data } }));
    chapter.value = out;
    saved.value = snapshot();
    msg.value = 'Saved. Publish the course when you’re ready for students to see it.';
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}

function add(type, at = chapter.value.blocks.length) {
  const b = { id: crypto.randomUUID(), type, v: 1, data: EMPTY[type]() };
  chapter.value.blocks.splice(at, 0, b);
  requestAnimationFrame(() => document.getElementById(`edit-${b.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
}
function move(i, d) {
  const list = chapter.value.blocks;
  [list[i], list[i + d]] = [list[i + d], list[i]];
}
function duplicate(i) {
  const copy = JSON.parse(JSON.stringify(chapter.value.blocks[i]));
  copy.id = crypto.randomUUID();
  chapter.value.blocks.splice(i + 1, 0, copy);
}
function remove(i) {
  const b = chapter.value.blocks[i];
  if (!confirm(`Delete this ${label(b.type)} block?`)) return;
  chapter.value.blocks.splice(i, 1);
}
function toggle(id) {
  const s = new Set(collapsed.value);
  if (s.has(id)) s.delete(id); else s.add(id);
  collapsed.value = s;
}
const label = (t) => types.value.find((x) => x.type === t)?.label || t;
const summaryOf = (b) => b.data.title || b.data.heading || b.data.pages || '';

// Bulk: one drill per selected video, in natural filename order —
// "Closed Triad 1-2" before "Closed Triad 1-10".
async function openBulk() {
  const { assets } = await get(`/admin/media?courseId=${courseId}&kind=video`);
  const used = new Set(chapter.value.blocks.map((b) => b.data.video).filter(Boolean));
  videos.value = assets.filter((a) => a.status !== 'failed' && !used.has(a.id))
    .sort((x, y) => x.title.localeCompare(y.title, undefined, { numeric: true }));
  bulkPick.value = [];
  bulkOpen.value = true;
}
function addBulk() {
  const chosen = videos.value.filter((v) => bulkPick.value.includes(v.id));
  for (const v of chosen) {
    chapter.value.blocks.push({ id: crypto.randomUUID(), type: 'drill', v: 1, data: { ...EMPTY.drill(), title: v.title, video: v.id } });
  }
  bulkOpen.value = false;
}

const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } };
const onUnload = (e) => { if (dirty.value) { e.preventDefault(); e.returnValue = ''; } };
onMounted(() => { window.addEventListener('keydown', onKey); window.addEventListener('beforeunload', onUnload); });
onBeforeUnmount(() => { window.removeEventListener('keydown', onKey); window.removeEventListener('beforeunload', onUnload); });
onBeforeRouteLeave(() => (dirty.value ? confirm('You have unsaved changes. Leave anyway?') : true));
</script>

<template>
  <div v-if="chapter && course" class="admin-page" :data-accent="course.accent">
    <div class="saving-bar">
      <RouterLink :to="`/admin/courses/${courseId}`" class="small">← {{ course.title }}</RouterLink>
      <span class="spacer" />
      <span v-if="dirty" class="small">Unsaved changes</span>
      <RouterLink :to="`/lessons/${course.slug}/learn?draft=1&ch=${chapter.id}`" class="btn small" target="_blank">Preview</RouterLink>
      <button class="btn small primary" :disabled="busy || !dirty" @click="save">{{ busy ? 'Saving…' : 'Save' }}</button>
    </div>
    <div v-if="msg" class="alert ok">{{ msg }}</div>
    <div v-if="error" class="alert error">{{ error }}</div>

    <div class="panel">
      <div class="field"><label>Chapter title</label><input v-model="chapter.title" type="text" /></div>
      <div class="field"><label>Short summary (optional)</label><input v-model="chapter.summary" type="text" placeholder="Shown on the course outline" /></div>
      <label class="check"><input v-model="chapter.is_preview" type="checkbox" /> Free preview — anyone can watch this chapter on the sales page</label>
    </div>

    <p v-if="!chapter.blocks.length" class="empty-state">This chapter is empty. Add a block below — or add drills straight from your uploaded videos.</p>

    <div v-for="(b, i) in chapter.blocks" :id="`edit-${b.id}`" :key="b.id" class="panel block">
      <div class="row head">
        <span class="chip" :class="{ accent: b.type === 'drill' }">{{ label(b.type) }}</span>
        <button type="button" class="linkish" @click="toggle(b.id)">{{ summaryOf(b) || '(untitled)' }} {{ collapsed.has(b.id) ? '▸' : '▾' }}</button>
        <span class="spacer" />
        <button type="button" class="btn small ghost" :disabled="i === 0" aria-label="Move up" @click="move(i, -1)">↑</button>
        <button type="button" class="btn small ghost" :disabled="i === chapter.blocks.length - 1" aria-label="Move down" @click="move(i, 1)">↓</button>
        <button type="button" class="btn small ghost" @click="duplicate(i)">Duplicate</button>
        <button type="button" class="btn small ghost" @click="remove(i)">Delete</button>
      </div>
      <BlockForm v-if="!collapsed.has(b.id)" :block="b" :course-id="courseId" />
    </div>

    <div class="panel add">
      <h3>Add a block</h3>
      <div class="types">
        <button v-for="t in types" :key="t.type" type="button" class="btn" @click="add(t.type)">
          <span><strong>{{ t.label }}</strong><span class="small muted d">{{ HELP[t.type] }}</span></span>
        </button>
      </div>
      <button type="button" class="btn small" style="margin-top:12px" @click="openBulk">+ Drills from uploaded videos…</button>
    </div>

    <div v-if="bulkOpen" class="modal-back" @click.self="bulkOpen = false">
      <div class="modal">
        <h2>Add drills from videos</h2>
        <p class="small muted">One Drill block per video, titled from the file name (you can rename them after). Videos already in this chapter are hidden.</p>
        <p v-if="!videos.length" class="empty-state">No unused videos for this course. Upload them in Media first.</p>
        <div v-else>
          <label class="check"><input type="checkbox" :checked="bulkPick.length === videos.length" @change="bulkPick = $event.target.checked ? videos.map((v) => v.id) : []" /> Select all ({{ videos.length }})</label>
          <ul class="bulk">
            <li v-for="v in videos" :key="v.id"><label class="check"><input v-model="bulkPick" type="checkbox" :value="v.id" /> {{ v.title }} <span class="small muted">{{ fmtDuration(v.durationMs) }} <span class="status" :class="v.status">{{ v.status }}</span></span></label></li>
          </ul>
        </div>
        <div class="row"><button class="btn primary" :disabled="!bulkPick.length" @click="addBulk">Add {{ bulkPick.length }} drills</button><button class="btn" @click="bulkOpen = false">Cancel</button></div>
      </div>
    </div>
  </div>
  <div v-else class="admin-page"><div v-if="error" class="alert error">{{ error }}</div><span v-else class="spinner" /></div>
</template>

<style scoped>
.block { border-left-width: 8px; }
.block .head { margin-bottom: 12px; }
.linkish { font: 500 1rem var(--font-head); background: none; border: 0; cursor: pointer; padding: 0; text-align: left; }
.types { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); }
.types .btn { justify-content: flex-start; text-align: left; }
.d { display: block; font-family: var(--font-body); font-weight: 400; margin-top: 3px; }
.bulk { list-style: none; padding: 0; max-height: 50vh; overflow: auto; margin: 10px 0 16px; }
.bulk li { padding: 4px 0; }
</style>
