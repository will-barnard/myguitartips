<script setup>
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { get, put, del } from '../api.js';
import RichEditor from './RichEditor.vue';

const route = useRoute();
const router = useRouter();
const page = ref(null);
const msg = ref('');
const error = ref('');
onMounted(async () => { page.value = await get(`/admin/pages/${route.params.id}`); });

async function save(status) {
  msg.value = ''; error.value = '';
  try {
    page.value = await put(`/admin/pages/${page.value.id}`, {
      title: page.value.title, slug: page.value.slug, body: page.value.body, excerpt: page.value.excerpt, status: status || page.value.status,
    });
    msg.value = page.value.status === 'published' ? 'Saved and live.' : 'Saved as draft.';
  } catch (e) { error.value = e.message; }
}
async function remove() {
  if (!confirm('Delete this page?')) return;
  try { await del(`/admin/pages/${page.value.id}`); router.push('/admin/pages'); } catch (e) { error.value = e.message; }
}
const viewUrl = () => (page.value.kind === 'news' ? `/news/${page.value.slug}` : `/${page.value.slug}`);
</script>

<template>
  <div v-if="page" class="admin-page">
    <div class="saving-bar">
      <RouterLink to="/admin/pages" class="small">← Pages &amp; news</RouterLink>
      <span class="status" :class="page.status">{{ page.status }}</span>
      <span class="spacer" />
      <a v-if="page.status === 'published'" :href="viewUrl()" target="_blank" class="btn small">View</a>
      <button class="btn small" @click="save()">Save</button>
      <button v-if="page.status !== 'published'" class="btn small primary" @click="save('published')">Publish</button>
      <button v-else class="btn small" @click="save('draft')">Unpublish</button>
    </div>
    <div v-if="msg" class="alert ok">{{ msg }}</div>
    <div v-if="error" class="alert error">{{ error }}</div>
    <div class="panel">
      <div class="field"><label>Title</label><input v-model="page.title" type="text" /></div>
      <div class="field"><label>Address</label><input v-model="page.slug" type="text" /><p class="hint">myguitartips.org{{ viewUrl() }}</p></div>
      <div v-if="page.kind === 'news'" class="field"><label>Teaser (optional)</label><input v-model="page.excerpt" type="text" placeholder="Shown on the home page and news list" /></div>
      <div class="field"><label>Content</label><RichEditor v-model="page.body" /></div>
      <button class="btn small ghost" @click="remove">Delete page</button>
    </div>
  </div>
</template>
