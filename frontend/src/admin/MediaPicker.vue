<script setup>
// Pick a file for a block or a course field — or upload one right here.
// Shows this course's files plus site-wide ones of the right kind.
import { ref, watch, onMounted } from 'vue';
import { get, fmtDuration } from '../api.js';
import { useUploads, ACCEPT } from './uploads.js';

const props = defineProps({
  courseId: { type: Number, default: null },
  kind: { type: String, required: true },          // video | image | pdf
  visibility: { type: String, default: 'private' }, // for uploads made here
  publicOnly: { type: Boolean, default: false },
});
const emit = defineEmits(['pick', 'close']);
const uploads = useUploads();
const assets = ref([]);
const q = ref('');
const loading = ref(true);

async function load() {
  loading.value = true;
  const qs = `kind=${props.kind}${props.courseId ? `&courseId=${props.courseId}` : ''}`;
  let list = (await get(`/admin/media?${qs}`)).assets;
  if (props.publicOnly) list = list.filter((a) => a.visibility === 'public');
  assets.value = list;
  loading.value = false;
}
onMounted(load);
watch(() => uploads.version, load);

function onFiles(e) {
  const files = e.target.files;
  if (!files?.length) return;
  // A single upload from here is picked automatically once it's ready.
  uploads.add(files, { courseId: props.courseId, visibility: props.visibility, onReady: files.length === 1 ? (id) => emit('pick', id) : null });
  e.target.value = '';
}
const KIND_LABEL = { video: 'a video', image: 'an image', pdf: 'a PDF' };
const shown = () => assets.value.filter((a) => !q.value || a.title.toLowerCase().includes(q.value.toLowerCase()));
</script>

<template>
  <div class="modal-back" @click.self="emit('close')">
    <div class="modal" role="dialog" aria-label="Choose a file">
      <div class="toolbar">
        <h2 style="margin:0">Choose {{ KIND_LABEL[kind] }}</h2>
        <span class="spacer" />
        <label class="btn small primary" style="margin:0">
          Upload new
          <input type="file" :accept="ACCEPT[kind]" multiple class="sr-only" @change="onFiles" />
        </label>
        <button class="btn small" @click="emit('close')">Cancel</button>
      </div>
      <p v-if="publicOnly" class="small muted">Only public files can be used here (it’s shown to visitors who haven’t bought the course).</p>
      <input v-model="q" type="search" placeholder="Filter by name" style="margin-bottom:12px" />
      <p v-if="loading" class="muted"><span class="spinner" /> Loading…</p>
      <p v-else-if="!shown().length" class="empty-state">Nothing here yet — upload one.</p>
      <div v-else class="grid">
        <button v-for="a in shown()" :key="a.id" type="button" class="item" :disabled="a.status === 'failed'" @click="emit('pick', a.id)">
          <img v-if="a.thumb" :src="a.thumb" alt="" class="pic" />
          <span v-else class="pic blank">{{ a.kind.toUpperCase() }}</span>
          <span class="t">{{ a.title }}</span>
          <span class="small muted">
            <span class="status" :class="a.status">{{ a.status }}</span>
            {{ fmtDuration(a.durationMs) }} {{ a.visibility === 'public' ? '· public' : '' }} {{ a.courseId ? '' : '· site-wide' }}
          </span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); }
.item { display: flex; flex-direction: column; gap: 4px; text-align: left; font: inherit; padding: 8px; background: var(--white); border: var(--line); border-radius: 8px; cursor: pointer; }
.item:hover { box-shadow: var(--shadow); }
.pic { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 4px; background: #222; }
.pic.blank { display: grid; place-items: center; color: #ddd; font: 500 0.8rem var(--font-head); }
.t { font-family: var(--font-head); font-size: 0.95rem; overflow-wrap: anywhere; }
</style>
