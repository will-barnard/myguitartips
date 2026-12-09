<script setup>
// A form field holding one file id: shows what's picked, opens the picker.
import { ref, watch } from 'vue';
import { get } from '../api.js';
import MediaPicker from './MediaPicker.vue';

const props = defineProps({
  modelValue: { type: String, default: null },
  courseId: { type: Number, default: null },
  kind: { type: String, required: true },
  visibility: { type: String, default: 'private' },
  publicOnly: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue']);
const open = ref(false);
const info = ref(null);

watch(() => props.modelValue, async (id) => {
  info.value = null;
  if (id) info.value = await get(`/admin/media/${id}`).catch(() => ({ title: 'Missing file', status: 'failed' }));
}, { immediate: true });

function pick(id) { emit('update:modelValue', id); open.value = false; }
</script>

<template>
  <div class="asset-field row">
    <template v-if="modelValue && info">
      <img v-if="info.playable?.poster || info.playable?.small || info.playable?.url" :src="info.playable.poster || info.playable.small || info.playable.url" alt="" class="thumb" />
      <span v-else class="thumb blank">{{ kind.toUpperCase() }}</span>
      <span class="name">{{ info.title }} <span class="status" :class="info.status">{{ info.status }}</span></span>
    </template>
    <span v-else class="muted small">None chosen</span>
    <span class="spacer" />
    <button type="button" class="btn small" @click="open = true">{{ modelValue ? 'Change' : 'Choose' }}</button>
    <button v-if="modelValue" type="button" class="btn small ghost" @click="emit('update:modelValue', null)">Remove</button>
    <MediaPicker v-if="open" :course-id="courseId" :kind="kind" :visibility="visibility" :public-only="publicOnly" @pick="pick" @close="open = false" />
  </div>
</template>

<style scoped>
.asset-field { background: var(--paper); border: 1.5px solid var(--ink); border-radius: 8px; padding: 8px; }
.name { font-size: 0.95rem; }
</style>
