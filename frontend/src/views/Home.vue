<script setup>
// "Splash page describing the books and accompanying video lessons", with
// links to Purchase and Lessons and a News/Updates strip (design doc).
// Hero copy is placeholder for Evan & Jake to rewrite.
import { ref, onMounted } from 'vue';
import { get, fmtDate } from '../api.js';
import CourseCard from '../components/CourseCard.vue';

const courses = ref([]);
const posts = ref([]);
onMounted(async () => {
  const [c, n] = await Promise.all([get('/site/catalog').catch(() => ({ courses: [] })), get('/site/news').catch(() => ({ posts: [] }))]);
  courses.value = c.courses;
  posts.value = n.posts.slice(0, 3);
});
</script>

<template>
  <section class="hero">
    <div class="wrap hero-inner">
      <div>
        <h1>Practical guitar, one drill at a time.</h1>
        <p class="lede">Every My Guitar Tips book comes with a full set of video lessons — a short intro, then bite-sized drills you can loop, slow down and tick off as you go.</p>
        <div class="row">
          <RouterLink to="/lessons" class="btn ink">Browse the lessons</RouterLink>
          <RouterLink to="/purchase" class="btn">Buy a book</RouterLink>
        </div>
      </div>
      <div class="books" aria-hidden="true">
        <div class="book" style="--c: var(--yellow)">Most Useful Triads</div>
        <div class="book" style="--c: var(--green)">Fretboard Boosters</div>
        <div class="book" style="--c: var(--cyan)">32 Fingerpicking Patterns</div>
      </div>
    </div>
  </section>

  <section class="wrap section">
    <h2>The lessons</h2>
    <div v-if="courses.length" class="grid">
      <CourseCard v-for="c in courses" :key="c.id" :course="c" />
    </div>
    <p v-else class="muted">Lessons are on their way.</p>
  </section>

  <section class="wrap section how">
    <h2>How it works</h2>
    <div class="steps">
      <div class="card"><span class="n">1</span><h3>Get the book</h3><p>Printed or PDF — either one unlocks the matching online lessons.</p></div>
      <div class="card"><span class="n">2</span><h3>Watch the intro</h3><p>A few minutes on what you’re learning and how to practise it.</p></div>
      <div class="card"><span class="n">3</span><h3>Drill it</h3><p>Short clips that loop. Slow them to half speed, then build up.</p></div>
    </div>
    <p class="small muted">Already own a book from somewhere else? <RouterLink to="/help">Get in touch</RouterLink> and we’ll add the lessons to your account.</p>
  </section>

  <section v-if="posts.length" class="wrap section">
    <div class="row"><h2>News</h2><span class="spacer" /><RouterLink to="/news">All news →</RouterLink></div>
    <div class="news">
      <RouterLink v-for="p in posts" :key="p.slug" :to="`/news/${p.slug}`" class="card news-item">
        <span class="small muted">{{ fmtDate(p.published_at) }}</span>
        <h3>{{ p.title }}</h3>
        <p class="small">{{ p.excerpt }}</p>
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
.hero { background: var(--paper); border-bottom: var(--line); padding: 56px 0 64px; }
.hero-inner { display: grid; gap: 40px; align-items: center; }
@media (min-width: 860px) { .hero-inner { grid-template-columns: 1.25fr 1fr; } }
.lede { font-size: 1.2rem; max-width: 34em; }
.books { display: flex; gap: 14px; justify-content: center; transform: rotate(-3deg); }
.book {
  background: var(--c); border: var(--line); border-radius: 6px 10px 10px 6px; box-shadow: var(--shadow-lg);
  width: 30%; max-width: 150px; aspect-ratio: 3 / 4.2; padding: 12px; display: flex; align-items: flex-end;
  font: 500 1.05rem/1.1 var(--font-head); border-left-width: 8px;
}
.book:nth-child(2) { transform: translateY(-18px) rotate(4deg); }
.section { padding-top: 56px; }
.grid { display: grid; gap: 24px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
.steps { display: grid; gap: 20px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); margin-bottom: 16px; }
.n { display: inline-grid; place-items: center; width: 36px; height: 36px; border: var(--line); border-radius: 50%; background: var(--yellow); font-family: var(--font-head); margin-bottom: 10px; }
.news { display: grid; gap: 20px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
.news-item { text-decoration: none; }
.news-item h3 { margin: 4px 0; }
</style>
