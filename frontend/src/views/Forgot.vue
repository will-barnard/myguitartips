<script setup>
import { ref } from 'vue';
import { post } from '../api.js';
import AuthCard from '../components/AuthCard.vue';

const email = ref('');
const sent = ref(false);
const error = ref('');
async function submit() {
  error.value = '';
  try { await post('/auth/forgot', { email: email.value }); sent.value = true; } catch (e) { error.value = e.message; }
}
</script>

<template>
  <AuthCard title="Forgot your password?">
    <div v-if="sent" class="alert ok">If there’s an account for <strong>{{ email }}</strong>, a reset link is on its way. It works for 2 hours.</div>
    <form v-else @submit.prevent="submit">
      <div v-if="error" class="alert error">{{ error }}</div>
      <p>We’ll email you a link to choose a new one. This also works if a teacher gave you access and you lost the email.</p>
      <div class="field"><label for="e">Email</label><input id="e" v-model="email" type="email" autocomplete="email" required /></div>
      <button class="btn ink">Send reset link</button>
    </form>
    <template #below><RouterLink to="/login">Back to sign in</RouterLink></template>
  </AuthCard>
</template>
