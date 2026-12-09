<script setup>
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

onMounted(async () => {
  try { info.value = await get(`/auth/invite/${route.params.token}`); } catch (e) { error.value = e.message; }
});
async function submit() {
  error.value = '';
  try { await auth.acceptInvite({ token: route.params.token, ...form.value }); router.replace('/admin'); } catch (e) { error.value = e.message; }
}
</script>

<template>
  <AuthCard title="Join My Guitar Tips">
    <div v-if="error" class="alert error">{{ error }}</div>
    <form v-if="info" @submit.prevent="submit">
      <p>You’re invited as <strong>{{ info.roles.join(' + ') }}</strong> with <strong>{{ info.email }}</strong>.</p>
      <div class="field"><label for="n">Your name</label><input id="n" v-model="form.displayName" type="text" required /><p class="hint">Shown on courses you teach.</p></div>
      <div class="field"><label for="p">Choose a password</label><input id="p" v-model="form.password" type="password" autocomplete="new-password" minlength="10" required /></div>
      <button class="btn ink">Accept invite</button>
    </form>
  </AuthCard>
</template>
