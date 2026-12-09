<script setup>
// About / Help / Terms / Privacy / Refunds and single news posts.
import { ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { get, fmtDate } from '../api.js';
import RichText from '../components/RichText.js';

const props = defineProps({ kind: { type: String, default: 'page' }, fixedSlug: { type: String, default: '' } });
const route = useRoute();
const page = ref(null);
const missing = ref(false);

watch(() => [props.fixedSlug, route.params.slug], async () => {
  page.value = null; missing.value = false;
  const slug = props.fixedSlug || route.params.slug;
  try {
    page.value = await get(`/site/${props.kind === 'news' ? 'news' : 'pages'}/${slug}`);
    document.title = `${page.value.title} — My Guitar Tips`;
  } catch { missing.value = true; }
}, { immediate: true });
</script>

<template>
  <div class="wrap page">
    <div v-if="missing">
      <h1>Coming soon</h1>
      <p class="muted">This page hasn’t been written yet.</p>
    </div>
    <article v-else-if="page">
      <RouterLink v-if="kind === 'news'" to="/news" class="small">← News</RouterLink>
      <h1>{{ page.title }}</h1>
      <p v-if="kind === 'news'" class="small muted">{{ fmtDate(page.published_at) }}</p>
      <RichText :doc="page.body" />
    </article>
  </div>
</template>

<style scoped>
.page { padding-top: 40px; max-width: 760px; }
</style>
