<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { get, post, fmtDate } from '../api.js';

const router = useRouter();
const pages = ref([]);
const error = ref('');
onMounted(async () => { pages.value = (await get('/admin/pages')).pages; });

async function create(kind) {
  const title = prompt(kind === 'news' ? 'Headline' : 'Page title');
  if (!title) return;
  try { const p = await post('/admin/pages', { kind, title }); router.push(`/admin/pages/${p.id}`); } catch (e) { error.value = e.message; }
}
</script>

<template>
  <div class="admin-page">
    <h1>Pages &amp; news</h1>
    <div v-if="error" class="alert error">{{ error }}</div>
    <div class="alert warn small">Terms, Privacy and Refund Policy need to be published before checkout goes live.</div>
    <div class="toolbar"><button class="btn small primary" @click="create('news')">+ News post</button><button class="btn small" @click="create('page')">+ Page</button></div>
    <table class="grid">
      <thead><tr><th>Title</th><th>Type</th><th>Address</th><th>Status</th><th>Updated</th></tr></thead>
      <tbody>
        <tr v-for="p in pages" :key="p.id">
          <td><RouterLink :to="`/admin/pages/${p.id}`"><strong>{{ p.title }}</strong></RouterLink> <span v-if="p.required" class="chip">required</span></td>
          <td class="small">{{ p.kind }}</td>
          <td class="small">/{{ p.kind === 'news' ? 'news/' : '' }}{{ p.slug }}</td>
          <td><span class="status" :class="p.status">{{ p.status }}</span></td>
          <td class="small">{{ fmtDate(p.updated_at) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
