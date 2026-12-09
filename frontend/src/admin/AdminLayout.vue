<script setup>
import { onMounted, onBeforeUnmount } from 'vue';
import { useAuth } from '../stores/auth.js';
import { useUploads } from './uploads.js';
import UploadQueue from './UploadQueue.vue';
import './admin.css';

const auth = useAuth();
const uploads = useUploads();

// Closing the tab mid-upload loses the upload; say so.
const guard = (e) => { if (uploads.busy) { e.preventDefault(); e.returnValue = ''; } };
onMounted(() => window.addEventListener('beforeunload', guard));
onBeforeUnmount(() => window.removeEventListener('beforeunload', guard));
</script>

<template>
  <div class="admin">
    <nav class="admin-nav" aria-label="Admin">
      <RouterLink to="/admin" exact-active-class="on">Overview</RouterLink>
      <RouterLink to="/admin/courses" active-class="on">Courses</RouterLink>
      <RouterLink to="/admin/media" active-class="on">Media</RouterLink>
      <RouterLink to="/admin/products" active-class="on">Products &amp; prices</RouterLink>
      <RouterLink to="/admin/access" active-class="on">Give access</RouterLink>
      <template v-if="auth.isAdmin">
        <RouterLink to="/admin/pages" active-class="on">Pages &amp; news</RouterLink>
        <RouterLink to="/admin/users" active-class="on">People</RouterLink>
        <RouterLink to="/admin/orders" active-class="on">Orders</RouterLink>
      </template>
      <span class="spacer" />
      <RouterLink to="/" class="small">View site →</RouterLink>
    </nav>
    <div class="admin-body">
      <RouterView />
    </div>
    <UploadQueue />
  </div>
</template>

<style scoped>
.admin { display: grid; grid-template-columns: 1fr; min-height: calc(100vh - 72px); }
/* The nav column's white + rule run the full page height even though the nav itself is sticky. */
@media (min-width: 900px) {
  .admin { grid-template-columns: 220px 1fr; background: linear-gradient(to right, var(--white) 218px, var(--ink) 218px, var(--ink) 220px, transparent 220px); }
}
.admin-nav { display: flex; flex-wrap: wrap; gap: 4px; padding: 14px; border-bottom: var(--line); background: var(--white); }
@media (min-width: 900px) {
  .admin-nav { flex-direction: column; flex-wrap: nowrap; border-bottom: 0; position: sticky; top: 72px; height: calc(100vh - 72px); background: none; }
}
.admin-nav a { font: 500 1rem var(--font-head); text-decoration: none; padding: 8px 12px; border-radius: 8px; border: 2px solid transparent; }
.admin-nav a:hover { border-color: var(--ink); }
.admin-nav a.on { background: var(--cyan); border-color: var(--ink); }
.admin-body { min-width: 0; }
</style>
