<script setup>
// Plain <video> on purpose: loop and playback speed are built in, which is
// most of what practising a 25-second drill needs.
// Picks one rendition for the screen rather than listing every <source>
// (browsers take the first playable one, not the best-sized one).
import { computed, ref, watch, onMounted } from 'vue';
import Icon from './Icon.vue';

const props = defineProps({
  media: { type: Object, default: null },  // playable() from the API
  loop: { type: Boolean, default: false },
  speed: { type: Number, default: 1 },
  controlsBar: { type: Boolean, default: true },
});
const emit = defineEmits(['expired', 'ended']);

const el = ref(null);
const looping = ref(props.loop);
const rate = ref(props.speed);
watch(() => props.loop, (v) => { looping.value = v; });
watch(() => props.speed, (v) => { rate.value = v; });

const src = computed(() => {
  const list = props.media?.sources || [];
  if (!list.length) return null;
  const want = Math.min(window.screen?.width || 1280, 2560) * (window.devicePixelRatio || 1) >= 1600 ? 1080 : 720;
  return (list.find((s) => s.tier >= want) || list[list.length - 1]).url;
});

function applyRate() { if (el.value) el.value.playbackRate = rate.value; }
watch(rate, applyRate);
onMounted(applyRate);

// Presigned links expire after a few hours; a 403 shows up as a media error.
// Ask the parent for fresh URLs and resume where we were.
let resumeAt = 0;
function onError() {
  resumeAt = el.value?.currentTime || 0;
  emit('expired');
}
// flush: 'post' — the <video> is re-keyed on a new src, so wait for the new element.
watch(src, () => {
  if (resumeAt && el.value) {
    const t = resumeAt; resumeAt = 0;
    const v = el.value;
    v.addEventListener('loadedmetadata', () => { v.currentTime = t; applyRate(); }, { once: true });
  }
}, { flush: 'post' });

const SPEEDS = [0.5, 0.75, 1];
</script>

<template>
  <div class="player">
    <div v-if="!media" class="placeholder">No video yet</div>
    <div v-else-if="media.status !== 'ready'" class="placeholder">
      <span v-if="media.status === 'processing'"><span class="spinner" /> Getting this video ready…</span>
      <span v-else>This video isn’t available right now.</span>
    </div>
    <video
      v-else
      ref="el"
      :key="src"
      :src="src"
      :poster="media.poster || undefined"
      :loop="looping"
      controls
      playsinline
      preload="metadata"
      controlslist="nodownload"
      @error="onError"
      @loadedmetadata="applyRate"
      @ended="emit('ended')"
    />
    <div v-if="controlsBar && media?.status === 'ready'" class="bar">
      <button type="button" class="btn small" :class="{ on: looping }" :aria-pressed="looping" @click="looping = !looping">
        <Icon name="loop" style="width:16px;height:16px" /> Loop
      </button>
      <div class="speeds" role="group" aria-label="Playback speed">
        <button v-for="s in SPEEDS" :key="s" type="button" class="btn small" :class="{ on: rate === s }" @click="rate = s">
          {{ s === 1 ? '1×' : `${s}×` }}
        </button>
      </div>
      <slot name="extra" />
    </div>
  </div>
</template>

<style scoped>
.player video, .placeholder {
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #111;
  border: var(--line);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  object-fit: contain;
}
.placeholder { display: grid; place-items: center; color: #eee; font-family: var(--font-head); }
.bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
.speeds { display: flex; gap: 6px; }
</style>
