<script setup>
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuth } from '../stores/auth.js';
import AuthCard from '../components/AuthCard.vue';

const auth = useAuth();
const route = useRoute();
const router = useRouter();
const form = ref({ displayName: '', email: '', password: '' });
const error = ref('');
const busy = ref(false);

async function submit() {
  error.value = ''; busy.value = true;
  try {
    await auth.register(form.value);
    router.replace(typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : '/account');
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}
</script>

<template>
  <AuthCard title="Create your account">
    <form @submit.prevent="submit">
      <div v-if="error" class="alert error">{{ error }}</div>
      <div class="field"><label for="n">Name</label><input id="n" v-model="form.displayName" type="text" autocomplete="name" /></div>
      <div class="field"><label for="e">Email</label><input id="e" v-model="form.email" type="email" autocomplete="email" required /><p class="hint">Use the email you bought your book with, so your lessons find you.</p></div>
      <div class="field"><label for="p">Password</label><input id="p" v-model="form.password" type="password" autocomplete="new-password" minlength="10" required /><p class="hint">At least 10 characters.</p></div>
      <button class="btn ink" :disabled="busy">Create account</button>
      <p class="small muted" style="margin-top:14px">By creating an account you agree to the <RouterLink to="/terms">terms</RouterLink> and <RouterLink to="/privacy">privacy policy</RouterLink>.</p>
    </form>
    <template #below>Already have an account? <RouterLink :to="{ path: '/login', query: route.query }">Sign in</RouterLink></template>
  </AuthCard>
</template>
