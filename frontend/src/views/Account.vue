<script setup>
import { ref, onMounted } from 'vue';
import { get, post, put } from '../api.js';
import { useAuth } from '../stores/auth.js';

const auth = useAuth();
const courses = ref(null);
const msg = ref('');
const err = ref('');
const name = ref(auth.user?.displayName || '');
const pw = ref({ current: '', password: '' });

onMounted(async () => { courses.value = (await get('/learn/mine')).courses; });

async function resend() {
  err.value = ''; msg.value = '';
  try { await post('/auth/resend-verification'); msg.value = 'Sent — check your inbox (and spam folder).'; } catch (e) { err.value = e.message; }
}
async function saveName() {
  err.value = ''; msg.value = '';
  try { await auth.updateProfile({ displayName: name.value }); msg.value = 'Saved.'; } catch (e) { err.value = e.message; }
}
async function savePw() {
  err.value = ''; msg.value = '';
  try { await put('/auth/password', pw.value); pw.value = { current: '', password: '' }; msg.value = 'Password changed.'; } catch (e) { err.value = e.message; }
}
</script>

<template>
  <div class="wrap page">
    <h1>My lessons</h1>
    <div v-if="auth.user && !auth.user.emailVerified" class="alert warn">
      Please confirm your email — lessons a teacher gives you only show up once it’s confirmed.
      <button class="btn small" @click="resend">Resend the email</button>
    </div>
    <div v-if="msg" class="alert ok">{{ msg }}</div>
    <div v-if="err" class="alert error">{{ err }}</div>

    <div v-if="!courses" class="muted"><span class="spinner" /> Loading…</div>
    <div v-else-if="courses.length" class="grid">
      <RouterLink v-for="c in courses" :key="c.id" :to="`/lessons/${c.slug}/learn`" class="card mine" :data-accent="c.accent">
        <div class="band" />
        <h2>{{ c.title }}</h2>
        <p class="small muted">{{ c.subtitle }}</p>
        <div class="progress"><div class="bar" :style="{ width: `${c.total ? (100 * c.done) / c.total : 0}%` }" /></div>
        <p class="small">{{ c.done }} / {{ c.total }} drills done</p>
        <span class="btn primary small">Continue</span>
      </RouterLink>
    </div>
    <div v-else class="card empty">
      <p>No lessons on your account yet.</p>
      <div class="row">
        <RouterLink to="/lessons" class="btn ink">Browse lessons</RouterLink>
        <RouterLink to="/help" class="btn">Bought a book elsewhere?</RouterLink>
      </div>
    </div>

    <section class="settings">
      <h2>Account</h2>
      <p class="small muted">Signed in as {{ auth.user?.email }}</p>
      <form class="card" @submit.prevent="saveName">
        <div class="field"><label for="n">Name</label><input id="n" v-model="name" type="text" /></div>
        <button class="btn small">Save name</button>
      </form>
      <form class="card" @submit.prevent="savePw">
        <div class="field"><label for="c">Current password</label><input id="c" v-model="pw.current" type="password" autocomplete="current-password" required /></div>
        <div class="field"><label for="np">New password</label><input id="np" v-model="pw.password" type="password" autocomplete="new-password" minlength="10" required /></div>
        <button class="btn small">Change password</button>
      </form>
    </section>
  </div>
</template>

<style scoped>
.page { padding-top: 40px; }
.grid { display: grid; gap: 22px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
.mine { text-decoration: none; position: relative; overflow: hidden; padding-top: 30px; }
.band { position: absolute; inset: 0 0 auto 0; height: 14px; background: var(--accent); border-bottom: var(--line); }
.mine h2 { font-size: 1.4rem; margin-bottom: 2px; }
.progress { height: 10px; border: var(--line); border-radius: 999px; background: var(--paper); overflow: hidden; margin-top: 10px; }
.progress .bar { height: 100%; background: var(--accent); }
.empty p { font-size: 1.1rem; }
.settings { margin-top: 56px; max-width: 520px; display: grid; gap: 16px; }
.settings h2 { margin: 0; }
.settings p { margin: 0; }
</style>
