<script setup>
// Floating progress panel for uploads; follows you around the admin.
import { ref, computed } from 'vue';
import { useUploads } from './uploads.js';
import { fmtBytes } from '../api.js';

const uploads = useUploads();
const open = ref(true);
const visible = computed(() => uploads.items.length > 0);
const label = { queued: 'Waiting', uploading: 'Uploading', processing: 'Encoding', ready: 'Ready', failed: 'Failed' };
</script>

<template>
  <div v-if="visible" class="queue">
    <div class="head row">
      <strong>Uploads</strong>
      <span class="small muted">{{ uploads.active.length }} in progress</span>
      <span class="spacer" />
      <button class="btn small ghost" @click="uploads.clearFinished()">Clear done</button>
      <button class="btn small ghost" @click="open = !open">{{ open ? 'Hide' : 'Show' }}</button>
    </div>
    <ul v-if="open">
      <li v-for="i in uploads.items" :key="i.key">
        <div class="row">
          <span class="name" :title="i.name">{{ i.name }}</span>
          <span class="spacer" />
          <span class="status" :class="i.status">{{ label[i.status] }}</span>
        </div>
        <div v-if="i.status === 'uploading'" class="bar"><div :style="{ width: `${Math.round(i.progress * 100)}%` }" /></div>
        <div class="small muted">{{ fmtBytes(i.bytes) }}<span v-if="i.status === 'processing'"> · the worker is making the web versions</span></div>
        <div v-if="i.error" class="small err">{{ i.error }}</div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.queue { position: fixed; right: 18px; bottom: 18px; width: min(380px, calc(100vw - 36px)); max-height: 50vh; overflow: auto; background: var(--white); border: var(--line); border-radius: var(--radius); box-shadow: var(--shadow-lg); z-index: 40; }
.head { padding: 10px 12px; border-bottom: 1.5px solid var(--ink); position: sticky; top: 0; background: var(--white); }
ul { list-style: none; margin: 0; padding: 6px 12px 12px; }
li { padding: 8px 0; border-bottom: 1px solid #ddd; }
.name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; font-size: 0.9rem; }
.bar { height: 8px; border: 1.5px solid var(--ink); border-radius: 999px; overflow: hidden; margin: 6px 0 2px; }
.bar div { height: 100%; background: var(--cyan); }
.err { color: #a1162b; }
</style>
