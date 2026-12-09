<script setup>
import { ref, onMounted } from 'vue';
import { get } from '../api.js';
import CourseCard from '../components/CourseCard.vue';

const courses = ref(null);
const error = ref('');
onMounted(async () => {
  try { courses.value = (await get('/site/catalog')).courses; } catch (e) { error.value = e.message; }
});
</script>

<template>
  <div class="wrap page">
    <h1>Lessons</h1>
    <p class="lede">Each book has its own lesson series. Take a look inside — the first chapter of every course is free to watch.</p>
    <div v-if="error" class="alert error">{{ error }}</div>
    <div v-else-if="!courses" class="muted"><span class="spinner" /> Loading…</div>
    <div v-else-if="courses.length" class="grid">
      <CourseCard v-for="c in courses" :key="c.id" :course="c" />
    </div>
    <p v-else class="muted">No lessons are published yet — check back soon.</p>
  </div>
</template>

<style scoped>
.page { padding-top: 40px; }
.lede { font-size: 1.15rem; max-width: 40em; }
.grid { display: grid; gap: 24px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); margin-top: 24px; }
</style>
