<script setup>
import { ref, onMounted } from 'vue';
import { get, fmtBytes, fmtDateTime } from '../api.js';
import { useAuth } from '../stores/auth.js';

const auth = useAuth();
const sys = ref(null);
const error = ref('');
onMounted(async () => { try { sys.value = await get('/admin/system'); } catch (e) { error.value = e.message; } });
const names = { email: 'Email (Resend)', storage: 'Media storage (R2)', publicMedia: 'Public media domain', backups: 'Nightly backups', checkout: 'Checkout (Stripe)' };
</script>

<template>
  <div class="admin-page">
    <h1>Hi{{ auth.user?.displayName ? `, ${auth.user.displayName}` : '' }}</h1>
    <div v-if="error" class="alert error">{{ error }}</div>
    <template v-if="sys">
      <div class="two-col">
        <div class="panel">
          <h2>Start here</h2>
          <ol class="steps">
            <li><RouterLink to="/admin/courses">Create a course</RouterLink> and add chapters</li>
            <li><RouterLink to="/admin/media">Upload the drill videos</RouterLink> — drop a whole folder at once</li>
            <li>Build each chapter from Learn / Drill / Tip blocks, then publish</li>
            <li><RouterLink to="/admin/products">Set prices</RouterLink> for the course and the books</li>
            <li><RouterLink to="/admin/access">Give access</RouterLink> to people who already own a book</li>
          </ol>
        </div>
        <div class="panel">
          <h2>Numbers</h2>
          <table class="grid">
            <tbody>
              <tr><td>Published courses</td><td>{{ sys.counts.published_courses }}</td></tr>
              <tr><td>Students</td><td>{{ sys.counts.students }}</td></tr>
              <tr><td>Active course access</td><td>{{ sys.counts.entitlements }}</td></tr>
              <tr><td>Access waiting to be claimed</td><td>{{ sys.counts.pending_grants }}</td></tr>
              <tr><td>Files</td><td>{{ sys.counts.files }} ({{ fmtBytes(sys.counts.original_bytes) }} of originals)</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div class="panel">
        <h2>Setup checks</h2>
        <table class="grid">
          <tbody>
            <tr v-for="(c, k) in sys.checks" :key="k">
              <td style="width:220px">{{ names[k] || k }}</td>
              <td style="width:90px"><span class="status" :class="c.ok ? 'ok' : (k === 'checkout' ? 'draft' : 'failed')">{{ c.ok ? 'OK' : (k === 'checkout' ? 'Later' : 'Fix') }}</span></td>
              <td class="small">{{ c.fix || (c.lastOkAt ? `Last backup ${fmtDateTime(c.lastOkAt)}` : '') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="sys.failedFiles.length" class="panel">
        <h2>Files that failed to process</h2>
        <ul><li v-for="f in sys.failedFiles" :key="f.id"><strong>{{ f.title }}</strong> — <span class="small">{{ f.error }}</span></li></ul>
        <RouterLink to="/admin/media">Retry from Media →</RouterLink>
      </div>
    </template>
  </div>
</template>

<style scoped>
.steps { padding-left: 1.3em; margin: 0; }
.steps li { margin-bottom: 6px; }
</style>
