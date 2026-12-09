<script setup>
// The design doc's "promotional lesson page vs purchased lesson page":
// one URL, which shows the sales view or a "start learning" view depending
// on whether you own it.
import { ref, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { get } from '../api.js';
import { useAuth } from '../stores/auth.js';
import RichText from '../components/RichText.js';
import VideoPlayer from '../components/VideoPlayer.vue';
import BlockView from '../components/BlockView.vue';
import BuyBox from '../components/BuyBox.vue';
import Icon from '../components/Icon.vue';

const route = useRoute();
const auth = useAuth();
const course = ref(null);
const error = ref('');

async function load() {
  error.value = '';
  try {
    course.value = await get(`/site/courses/${route.params.slug}`);
    document.title = `${course.value.title} — My Guitar Tips`;
  } catch (e) { error.value = e.status === 404 ? 'We couldn’t find that course.' : e.message; }
}
watch(() => route.params.slug, load, { immediate: true });

const typeLabel = { learn: 'Lesson', drill: 'Drill', video: 'Video', image: 'Images', bookref: 'Book pages', tip: 'Tip' };
const drillCount = (ch) => ch.outline.filter((b) => b.type === 'drill').length;
const hero = computed(() => course.value?.promo || null);
</script>

<template>
  <div v-if="error" class="wrap page"><div class="alert error">{{ error }}</div><RouterLink to="/lessons">← All lessons</RouterLink></div>
  <div v-else-if="!course" class="wrap page muted"><span class="spinner" /> Loading…</div>
  <div v-else :data-accent="course.accent">
    <section class="hero">
      <div class="wrap hero-grid">
        <div>
          <RouterLink to="/lessons" class="small back">← All lessons</RouterLink>
          <div v-if="course.status !== 'published'" class="alert warn small">Staff view: this course is {{ course.status }}.</div>
          <h1>{{ course.title }}</h1>
          <p v-if="course.subtitle" class="lede">{{ course.subtitle }}</p>
          <p v-if="course.teachers.length" class="small">With {{ course.teachers.map((t) => t.name).join(' & ') }}</p>
          <div class="row">
            <span class="chip">{{ course.counts.chapters }} chapters</span>
            <span class="chip">{{ course.counts.drills }} drills</span>
          </div>
          <div class="row cta">
            <RouterLink v-if="course.owned || course.canEdit" :to="`/lessons/${course.slug}/learn`" class="btn ink">
              <Icon name="play" style="width:18px;height:18px" /> {{ course.owned ? 'Start learning' : 'Open (staff)' }}
            </RouterLink>
            <a v-else href="#buy" class="btn ink">Get this course</a>
            <RouterLink v-if="course.canEdit" :to="`/admin/courses/${course.id}`" class="btn">Edit</RouterLink>
          </div>
        </div>
        <div>
          <VideoPlayer v-if="hero" :media="hero" :controls-bar="false" />
          <img v-else-if="course.cover?.url" :src="course.cover.url" :alt="`${course.title} cover`" class="cover" />
        </div>
      </div>
    </section>

    <div class="wrap body">
      <RichText v-if="course.summary" :doc="course.summary" class="summary" />

      <h2>What’s inside</h2>
      <ol class="outline">
        <li v-for="ch in course.chapters" :key="ch.id" class="card chapter" :class="{ open: ch.isPreview }">
          <div class="row">
            <h3>{{ ch.title }}</h3>
            <span v-if="ch.isPreview" class="chip accent">Free preview</span>
            <span v-else-if="!course.owned" class="muted small"><Icon name="lock" class="lock" /> With purchase</span>
            <span class="spacer" />
            <span class="small muted">{{ drillCount(ch) }} drills</span>
          </div>
          <p v-if="ch.summary" class="small">{{ ch.summary }}</p>
          <div v-if="ch.isPreview && ch.blocks" class="preview">
            <BlockView v-for="b in ch.blocks" :key="b.id" :block="b" :media="course.media" @expired="load" />
          </div>
          <ul v-else class="mini">
            <li v-for="(b, i) in ch.outline.filter((x) => x.title)" :key="i">{{ typeLabel[b.type] }}: {{ b.title }}</li>
          </ul>
        </li>
      </ol>

      <section v-if="!course.owned" id="buy" class="buy-section">
        <h2>Get it</h2>
        <BuyBox v-if="course.products.length" :products="course.products" />
        <p v-else class="muted">Not on sale yet.</p>
        <p v-if="!auth.user" class="small muted">Already bought the book? <RouterLink :to="{ path: '/login', query: { next: route.fullPath } }">Sign in</RouterLink> to see your lessons.</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 40px; }
.hero { background: var(--accent); border-bottom: var(--line); padding: 32px 0 44px; }
.hero-grid { display: grid; gap: 32px; align-items: center; }
@media (min-width: 900px) { .hero-grid { grid-template-columns: 1fr 1fr; } }
.back { display: inline-block; margin-bottom: 12px; }
.lede { font-size: 1.2rem; }
.cta { margin-top: 20px; }
.cover { border: var(--line); border-radius: var(--radius); box-shadow: var(--shadow-lg); }
.body { padding-top: 40px; max-width: 860px; }
.summary { font-size: 1.1rem; margin-bottom: 40px; }
.outline { list-style: none; padding: 0; display: grid; gap: 16px; }
.chapter h3 { margin: 0; }
.chapter p { margin: 8px 0 0; }
.chapter.open { border-width: 3px; }
.preview { margin-top: 20px; }
.mini { margin: 10px 0 0; padding-left: 1.2em; font-size: 0.9rem; color: var(--muted); columns: 2 220px; }
.buy-section { margin-top: 48px; }
</style>
