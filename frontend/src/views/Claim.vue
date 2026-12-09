<script setup>
// Landing page for the "your lessons are ready" email a teacher's access
// grant sends. The link proves the inbox: new people set a password,
// existing account holders are signed straight in.
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { get } from '../api.js';
import { useAuth } from '../stores/auth.js';
import AuthCard from '../components/AuthCard.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuth();
const info = ref(null);
const error = ref('');
const form = ref({ displayName: '', password: '' });
const busy = ref(false);

onMounted(async () => {
  try { info.value = await get(`/auth/claim/${route.params.token}`); } catch (e) { error.value = e.message; }
});

async function submit() {
  error.value = ''; busy.value = true;
  try {
    await auth.claim({ token: route.params.token, ...(info.value.hasAccount ? {} : form.value) });
    router.replace('/account');
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}
</script>

<template>
  <AuthCard title="Your lessons are ready">
    <div v-if="error" class="alert error">{{ error }} <RouterLink v-if="!info" to="/forgot">Use “forgot password” instead</RouterLink></div>
    <p v-if="!info && !error" class="muted"><span class="spinner" /> Checking your link…</p>
    <form v-else-if="info" @submit.prevent="submit">
      <p>Access for <strong>{{ info.email }}</strong>:</p>
      <ul><li v-for="c in info.courses" :key="c">{{ c }}</li></ul>
      <template v-if="!info.hasAccount">
        <div class="field"><label for="n">Your name</label><input id="n" v-model="form.displayName" type="text" autocomplete="name" /></div>
        <div class="field"><label for="p">Choose a password</label><input id="p" v-model="form.password" type="password" autocomplete="new-password" minlength="10" required /><p class="hint">At least 10 characters.</p></div>
        <button class="btn ink" :disabled="busy">Create account &amp; start</button>
      </template>
      <button v-else class="btn ink" :disabled="busy">Add to my account</button>
    </form>
  </AuthCard>
</template>
