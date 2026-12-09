<script setup>
import { ref, onMounted } from 'vue';
import { get } from '../api.js';

// Only pages that are published show up, so unfinished drafts never 404.
const pages = ref([]);
onMounted(async () => { pages.value = (await get('/site/pages').catch(() => ({ pages: [] }))).pages; });
</script>

<template>
  <footer class="site-footer">
    <div class="wrap row">
      <span class="brand">My Guitar Tips</span>
      <span class="spacer" />
      <RouterLink to="/lessons">Lessons</RouterLink>
      <RouterLink to="/news">News</RouterLink>
      <RouterLink v-for="p in pages" :key="p.slug" :to="`/${p.slug}`">{{ p.title }}</RouterLink>
    </div>
  </footer>
</template>

<style scoped>
.site-footer { margin-top: 80px; border-top: var(--line); background: var(--cyan); padding: 24px 0; font-size: 0.95rem; }
.brand { font-family: var(--font-head); font-weight: 500; }
a { text-decoration: none; }
a:hover { text-decoration: underline; }
</style>
