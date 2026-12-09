<script setup>
import { ref, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { post } from '../api.js';
import { useAuth } from '../stores/auth.js';
import AuthCard from '../components/AuthCard.vue';

const route = useRoute();
const auth = useAuth();
const state = ref('working');
const error = ref('');
const claimed = ref(0);
onMounted(async () => {
  try {
    const r = await post('/auth/verify', { token: route.params.token });
    claimed.value = r.claimed;
    state.value = 'ok';
    await auth.load();
  } catch (e) { error.value = e.message; state.value = 'error'; }
});
</script>

<template>
  <AuthCard title="Confirm your email">
    <p v-if="state === 'working'" class="muted"><span class="spinner" /> Confirming…</p>
    <template v-else-if="state === 'ok'">
      <div class="alert ok">Thanks — your email is confirmed.<span v-if="claimed"> We found {{ claimed }} course{{ claimed === 1 ? '' : 's' }} waiting for you.</span></div>
      <RouterLink :to="auth.user ? '/account' : '/login'" class="btn ink">{{ auth.user ? 'Go to my lessons' : 'Sign in' }}</RouterLink>
    </template>
    <div v-else class="alert error">{{ error }}</div>
  </AuthCard>
</template>
