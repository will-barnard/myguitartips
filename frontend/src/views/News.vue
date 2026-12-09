<script setup>
import { ref, onMounted } from 'vue';
import { get, fmtDate } from '../api.js';

const posts = ref(null);
onMounted(async () => { posts.value = (await get('/site/news')).posts; });
</script>

<template>
  <div class="wrap page">
    <h1>News</h1>
    <div v-if="!posts" class="muted"><span class="spinner" /> Loading…</div>
    <p v-else-if="!posts.length" class="muted">No news yet.</p>
    <div v-else class="list">
      <RouterLink v-for="p in posts" :key="p.slug" :to="`/news/${p.slug}`" class="card item">
        <span class="small muted">{{ fmtDate(p.published_at) }}</span>
        <h2>{{ p.title }}</h2>
        <p>{{ p.excerpt }}</p>
      </RouterLink>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 40px; max-width: 800px; }
.list { display: grid; gap: 18px; }
.item { text-decoration: none; }
.item h2 { margin: 4px 0 6px; font-size: 1.4rem; }
.item p { margin: 0; }
</style>
