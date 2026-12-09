<script setup>
// Student-side renderer for one curriculum block. Unknown types render
// nothing, so adding a type on the backend never breaks an old page.
import { computed } from 'vue';
import RichText from './RichText.js';
import VideoPlayer from './VideoPlayer.vue';
import Icon from './Icon.vue';

const props = defineProps({
  block: { type: Object, required: true },
  media: { type: Object, default: () => ({}) },
  done: { type: Boolean, default: false },
  courseSlug: { type: String, default: '' },
  trackable: { type: Boolean, default: false },  // show "mark done" (owners)
  hasPdf: { type: Boolean, default: false },
});
const emit = defineEmits(['toggle-done', 'expired']);
const d = computed(() => props.block.data);
</script>

<template>
  <section class="block" :class="`b-${block.type}`" :id="`b-${block.id}`">
    <template v-if="block.type === 'learn'">
      <h3 v-if="d.heading">{{ d.heading }}</h3>
      <RichText :doc="d.text" />
      <div v-if="d.images.length" class="images">
        <figure v-for="img in d.images" :key="img.asset">
          <img v-if="media[img.asset]?.url" :src="media[img.asset].url" :alt="img.caption || ''" loading="lazy" />
          <figcaption v-if="img.caption">{{ img.caption }}</figcaption>
        </figure>
      </div>
    </template>

    <template v-else-if="block.type === 'drill'">
      <div class="drill-head row">
        <span class="chip accent">Drill</span>
        <h3>{{ d.title }}</h3>
        <span v-if="d.bpm" class="chip">♩ = {{ d.bpm }}</span>
      </div>
      <VideoPlayer :media="media[d.video]" :loop="d.loop" :speed="d.speed" @expired="emit('expired')">
        <template #extra>
          <span class="spacer" />
          <RouterLink v-if="courseSlug && trackable" class="btn small ghost" :to="`/lessons/${courseSlug}/drill/${block.id}`">Focus mode</RouterLink>
          <button v-if="trackable" type="button" class="btn small" :class="{ on: done }" @click="emit('toggle-done')">
            <Icon name="check" style="width:16px;height:16px" /> {{ done ? 'Done' : 'Mark done' }}
          </button>
        </template>
      </VideoPlayer>
      <RichText v-if="d.text" :doc="d.text" class="drill-notes" />
    </template>

    <template v-else-if="block.type === 'video'">
      <h3 v-if="d.title">{{ d.title }}</h3>
      <VideoPlayer :media="media[d.video]" :controls-bar="false" @expired="emit('expired')" />
      <p v-if="d.caption" class="muted small caption">{{ d.caption }}</p>
    </template>

    <template v-else-if="block.type === 'image'">
      <div class="images">
        <figure v-for="img in d.images" :key="img.asset">
          <img v-if="media[img.asset]?.url" :src="media[img.asset].url" :alt="img.caption || ''" loading="lazy" />
          <figcaption v-if="img.caption">{{ img.caption }}</figcaption>
        </figure>
      </div>
    </template>

    <template v-else-if="block.type === 'bookref'">
      <div class="bookref card">
        <Icon name="book" class="bookicon" />
        <div>
          <strong>In the book: pages {{ d.pages }}</strong>
          <p v-if="d.note" class="small">{{ d.note }}</p>
        </div>
        <span class="spacer" />
        <a v-if="hasPdf && trackable" class="btn small" :href="`/api/learn/courses/${courseSlug}/pdf`">
          <Icon name="download" style="width:16px;height:16px" /> PDF
        </a>
      </div>
    </template>

    <template v-else-if="block.type === 'tip'">
      <aside class="tip card" :class="`tone-${d.tone}`">
        <strong class="tip-label">{{ d.tone === 'warning' ? 'Watch out' : d.tone === 'note' ? 'Note' : 'Tip' }}</strong>
        <RichText :doc="d.text" />
      </aside>
    </template>
  </section>
</template>

<style scoped>
.block { margin: 0 0 36px; }
.drill-head { margin-bottom: 10px; }
.drill-head h3 { margin: 0; }
.drill-notes { margin-top: 14px; }
.images { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); margin-top: 12px; }
figure { margin: 0; }
figure img { border: var(--line); border-radius: 8px; background: var(--white); width: 100%; }
figcaption { font-size: 0.9rem; color: var(--muted); margin-top: 6px; }
.caption { margin-top: 8px; }
.bookref { display: flex; gap: 14px; align-items: center; background: var(--paper); }
.bookref p { margin: 2px 0 0; }
.bookicon { width: 30px; height: 30px; flex: none; }
.tip { box-shadow: none; }
.tone-tip { background: #e2f3e8; }
.tone-note { background: #e0eff1; }
.tone-warning { background: #f9e4e7; }
.tip-label { font-family: var(--font-head); display: block; margin-bottom: 4px; }
</style>
