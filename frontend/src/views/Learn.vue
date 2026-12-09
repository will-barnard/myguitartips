<script setup>
// The purchased course: chapter list on the side, one chapter at a time.
import { computed, watch, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useLearn } from '../stores/learn.js';
import BlockView from '../components/BlockView.vue';
import Icon from '../components/Icon.vue';

const route = useRoute();
const router = useRouter();
const learn = useLearn();
const error = ref('');
const draft = computed(() => route.query.draft === '1');

async function load(force = false) {
  error.value = '';
  try {
    await learn.load(route.params.slug, { draft: draft.value, force });
    document.title = `${learn.course.title} — My Guitar Tips`;
  } catch (e) {
    error.value = e.status === 403 ? 'You don’t have this course yet.' : e.status === 404 ? 'We couldn’t find that course.' : e.message;
  }
}
watch(() => [route.params.slug, draft.value], () => load(), { immediate: true });

const chapters = computed(() => learn.course?.chapters || []);
const drillsIn = (ch) => ch.blocks.filter((b) => b.type === 'drill');
const doneIn = (ch) => drillsIn(ch).filter((b) => learn.completed.has(b.id)).length;

// Default chapter: the first with unfinished drills — "continue where you left off".
const current = computed(() => {
  const list = chapters.value;
  if (!list.length) return null;
  return list.find((c) => c.id === route.query.ch)
    || list.find((c) => drillsIn(c).some((b) => !learn.completed.has(b.id)))
    || list[0];
});
const idx = computed(() => chapters.value.indexOf(current.value));
const go = (ch) => router.replace({ query: { ...route.query, ch: ch.id } });
watch(() => route.query.ch, () => window.scrollTo({ top: 0 }));

const totalDone = computed(() => learn.completed.size);
// Phones: the chapter list folds away so the lesson isn't a screen below.
const showChapters = ref(false);
watch(() => route.query.ch, () => { showChapters.value = false; });
async function toggle(b) {
  try { await learn.toggle(b.id); } catch (e) { error.value = e.message; }
}
</script>

<template>
  <div v-if="error && !learn.course" class="wrap page">
    <div class="alert error">{{ error }}</div>
    <RouterLink :to="`/lessons/${route.params.slug}`" class="btn">See the course</RouterLink>
  </div>
  <div v-else-if="!learn.course" class="wrap page muted"><span class="spinner" /> Loading…</div>
  <div v-else class="learn" :data-accent="learn.course.accent">
    <div v-if="learn.course.isDraftPreview" class="draft-bar">Preview of the unpublished draft — students see the last published version.</div>
    <aside class="side">
      <RouterLink :to="`/lessons/${learn.course.slug}`" class="small">← Course page</RouterLink>
      <h2>{{ learn.course.title }}</h2>
      <div class="progress" :title="`${totalDone} of ${learn.drillCount} drills done`">
        <div class="bar" :style="{ width: `${learn.drillCount ? (100 * totalDone) / learn.drillCount : 0}%` }" />
      </div>
      <p class="small muted">{{ totalDone }} / {{ learn.drillCount }} drills done</p>
      <a v-if="learn.course.hasPdf" class="btn small" :href="`/api/learn/courses/${learn.course.slug}/pdf`">
        <Icon name="download" style="width:16px;height:16px" /> Download the PDF
      </a>
      <button type="button" class="btn small ch-toggle" :aria-expanded="showChapters" @click="showChapters = !showChapters">
        Chapter {{ idx + 1 }} of {{ chapters.length }} {{ showChapters ? '▴' : '▾' }}
      </button>
      <nav class="chapters" :class="{ open: showChapters }" aria-label="Chapters">
        <button
          v-for="(ch, i) in chapters" :key="ch.id" type="button"
          class="ch" :class="{ active: ch === current }" @click="go(ch)"
        >
          <span class="num">{{ i + 1 }}</span>
          <span class="t">{{ ch.title }}</span>
          <span v-if="drillsIn(ch).length" class="small count" :class="{ complete: doneIn(ch) === drillsIn(ch).length }">
            {{ doneIn(ch) }}/{{ drillsIn(ch).length }}
          </span>
        </button>
      </nav>
    </aside>

    <article v-if="current" class="main">
      <div v-if="error" class="alert error">{{ error }}</div>
      <p class="small muted">Chapter {{ idx + 1 }} of {{ chapters.length }}</p>
      <h1>{{ current.title }}</h1>
      <p v-if="current.summary" class="lede">{{ current.summary }}</p>
      <BlockView
        v-for="b in current.blocks" :key="b.id" :block="b" :media="learn.course.media"
        :done="learn.completed.has(b.id)" :course-slug="learn.course.slug" trackable :has-pdf="learn.course.hasPdf"
        @toggle-done="toggle(b)" @expired="load(true)"
      />
      <div class="row pager">
        <button v-if="idx > 0" class="btn" @click="go(chapters[idx - 1])"><Icon name="left" style="width:18px;height:18px" /> {{ chapters[idx - 1].title }}</button>
        <span class="spacer" />
        <button v-if="idx < chapters.length - 1" class="btn primary" @click="go(chapters[idx + 1])">{{ chapters[idx + 1].title }} <Icon name="right" style="width:18px;height:18px" /></button>
      </div>
    </article>
  </div>
</template>

<style scoped>
.page { padding-top: 40px; }
.learn { display: grid; grid-template-columns: 1fr; max-width: 1240px; margin: 0 auto; gap: 0; position: relative; }
@media (min-width: 960px) { .learn { grid-template-columns: 300px 1fr; } }
.draft-bar { grid-column: 1 / -1; background: var(--yellow); border-bottom: var(--line); padding: 8px 20px; font-family: var(--font-head); }
.side { padding: 24px 20px; border-bottom: var(--line); }
@media (min-width: 960px) { .side { border-bottom: 0; border-right: var(--line); position: sticky; top: 72px; align-self: start; max-height: calc(100vh - 72px); overflow: auto; } }
.side h2 { font-size: 1.4rem; margin: 10px 0; }
.progress { height: 12px; border: var(--line); border-radius: 999px; background: var(--white); overflow: hidden; }
.progress .bar { height: 100%; background: var(--accent); border-right: 2px solid var(--ink); }
.chapters { display: none; flex-direction: column; gap: 6px; margin-top: 18px; }
.chapters.open { display: flex; }
.ch-toggle { margin-top: 12px; }
@media (min-width: 960px) { .chapters { display: flex; } .ch-toggle { display: none; } }
.ch { display: flex; gap: 10px; align-items: center; text-align: left; font: inherit; padding: 8px 10px; border: 2px solid transparent; border-radius: 8px; background: none; cursor: pointer; color: var(--ink); }
.ch:hover { border-color: var(--ink); }
.ch.active { background: var(--accent); border-color: var(--ink); box-shadow: 2px 2px 0 var(--ink); }
.num { width: 26px; height: 26px; flex: none; display: grid; place-items: center; border: var(--line); border-radius: 50%; background: var(--white); font: 500 0.8rem var(--font-head); }
.t { flex: 1; font-family: var(--font-head); }
.count.complete { font-weight: 600; }
.main { padding: 28px 20px 40px; max-width: 860px; width: 100%; }
@media (min-width: 960px) { .main { padding: 36px 44px; } }
.lede { font-size: 1.1rem; }
.pager { margin-top: 40px; }
</style>
