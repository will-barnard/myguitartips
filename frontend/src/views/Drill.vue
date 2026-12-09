<script setup>
// The design doc's "Drill viewing page": title, the video, previous/next
// drill, back to the lesson. Steps through every drill and video in the
// course in order, across chapters. Arrow keys work too.
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useLearn } from '../stores/learn.js';
import VideoPlayer from '../components/VideoPlayer.vue';
import RichText from '../components/RichText.js';
import Icon from '../components/Icon.vue';

const route = useRoute();
const router = useRouter();
const learn = useLearn();
const error = ref('');

async function load(force = false) {
  try { await learn.load(route.params.slug, { force }); } catch (e) { error.value = e.message; }
}
watch(() => route.params.slug, () => load(), { immediate: true });

const i = computed(() => learn.playable.findIndex((p) => p.block.id === route.params.blockId));
const cur = computed(() => learn.playable[i.value] || null);
const prev = computed(() => (i.value > 0 ? learn.playable[i.value - 1] : null));
const next = computed(() => (i.value >= 0 && i.value < learn.playable.length - 1 ? learn.playable[i.value + 1] : null));
const to = (p) => `/lessons/${route.params.slug}/drill/${p.block.id}`;
const title = computed(() => cur.value?.block.data.title || cur.value?.chapter.title || '');
watch(title, (t) => { if (t) document.title = `${t} — My Guitar Tips`; });

function onKey(e) {
  if (e.target.closest('input, textarea, video')) return;
  if (e.key === 'ArrowRight' && next.value) router.push(to(next.value));
  if (e.key === 'ArrowLeft' && prev.value) router.push(to(prev.value));
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));

async function toggle() {
  try { await learn.toggle(cur.value.block.id); } catch (e) { error.value = e.message; }
}
</script>

<template>
  <div class="wrap drill" :data-accent="learn.course?.accent">
    <div v-if="error" class="alert error">{{ error }}</div>
    <div v-if="!learn.course" class="muted"><span class="spinner" /> Loading…</div>
    <div v-else-if="!cur" class="alert warn">That drill isn’t in this course any more. <RouterLink :to="`/lessons/${route.params.slug}/learn`">Back to the lessons</RouterLink></div>
    <template v-else>
      <div class="row top">
        <RouterLink :to="{ path: `/lessons/${route.params.slug}/learn`, query: { ch: cur.chapter.id }, hash: `#b-${cur.block.id}` }" class="btn small">
          <Icon name="left" style="width:16px;height:16px" /> {{ cur.chapter.title }}
        </RouterLink>
        <span class="spacer" />
        <span class="small muted">{{ i + 1 }} of {{ learn.playable.length }}</span>
      </div>
      <h1>{{ title }}</h1>
      <VideoPlayer :key="cur.block.id" :media="learn.course.media[cur.block.data.video]" :loop="cur.block.data.loop ?? false" :speed="cur.block.data.speed || 1" @expired="load(true)">
        <template #extra>
          <span class="spacer" />
          <button v-if="cur.block.type === 'drill'" type="button" class="btn small" :class="{ on: learn.completed.has(cur.block.id) }" @click="toggle">
            <Icon name="check" style="width:16px;height:16px" /> {{ learn.completed.has(cur.block.id) ? 'Done' : 'Mark done' }}
          </button>
        </template>
      </VideoPlayer>
      <RichText v-if="cur.block.data.text" :doc="cur.block.data.text" class="notes" />
      <div class="row pager">
        <RouterLink v-if="prev" :to="to(prev)" class="btn"><Icon name="left" style="width:18px;height:18px" /> Previous</RouterLink>
        <span class="spacer" />
        <RouterLink v-if="next" :to="to(next)" class="btn primary">Next <Icon name="right" style="width:18px;height:18px" /></RouterLink>
      </div>
    </template>
  </div>
</template>

<style scoped>
.drill { max-width: 960px; padding-top: 24px; }
.top { margin-bottom: 18px; }
.notes { margin-top: 18px; }
.pager { margin-top: 28px; }
</style>
