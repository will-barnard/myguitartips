<script setup>
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuth } from '../stores/auth.js';
import AuthCard from '../components/AuthCard.vue';

const auth = useAuth();
const route = useRoute();
const router = useRouter();
const email = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  error.value = ''; busy.value = true;
  try {
    await auth.login(email.value, password.value);
    router.replace(typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : (auth.isStaff ? '/admin' : '/account'));
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}
</script>

<template>
  <AuthCard title="Sign in">
    <form @submit.prevent="submit">
      <div v-if="error" class="alert error">{{ error }}</div>
      <div class="field"><label for="e">Email</label><input id="e" v-model="email" type="email" autocomplete="email" required /></div>
      <div class="field"><label for="p">Password</label><input id="p" v-model="password" type="password" autocomplete="current-password" required /></div>
      <div class="row">
        <button class="btn ink" :disabled="busy">Sign in</button>
        <span class="spacer" />
        <RouterLink to="/forgot" class="small">Forgot password?</RouterLink>
      </div>
    </form>
    <template #below>New here? <RouterLink :to="{ path: '/register', query: route.query }">Create an account</RouterLink></template>
  </AuthCard>
</template>
