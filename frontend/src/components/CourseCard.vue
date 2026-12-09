<script setup>
import { computed } from 'vue';
import { money } from '../api.js';

const props = defineProps({ course: { type: Object, required: true } });
const fromPrice = computed(() => {
  const prices = (props.course.products || []).filter((p) => p.courseIds.length === 1).map((p) => p.priceCents);
  return prices.length ? Math.min(...prices) : null;
});
</script>

<template>
  <RouterLink :to="`/lessons/${course.slug}`" class="course-card" :data-accent="course.accent">
    <div class="cover">
      <img v-if="course.cover?.url" :src="course.cover.small || course.cover.url" :alt="`${course.title} cover`" loading="lazy" />
      <span v-else class="cover-title">{{ course.title }}</span>
    </div>
    <div class="body">
      <h3>{{ course.title }}</h3>
      <p v-if="course.subtitle" class="muted">{{ course.subtitle }}</p>
      <div class="row small">
        <span class="chip accent">{{ course.counts.chapters }} chapters</span>
        <span class="chip">{{ course.counts.drills }} drills</span>
        <span class="spacer" />
        <strong v-if="fromPrice != null">from {{ money(fromPrice) }}</strong>
      </div>
    </div>
  </RouterLink>
</template>

<style scoped>
.course-card {
  display: flex; flex-direction: column; text-decoration: none; color: var(--ink);
  background: var(--white); border: var(--line); border-radius: var(--radius); box-shadow: var(--shadow-lg);
  overflow: hidden; transition: transform 0.1s;
}
.course-card:hover { transform: translate(-2px, -2px); box-shadow: 7px 7px 0 var(--ink); }
.cover { background: var(--accent); border-bottom: var(--line); aspect-ratio: 4 / 3; display: grid; place-items: center; overflow: hidden; }
.cover img { width: 100%; height: 100%; object-fit: cover; }
.cover-title { font: 500 1.8rem/1.1 var(--font-head); padding: 24px; text-align: center; }
.body { padding: 16px 18px 18px; }
.body h3 { margin-bottom: 4px; }
.body p { margin-bottom: 12px; }
</style>
