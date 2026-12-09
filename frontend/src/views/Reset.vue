<script setup>
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuth } from '../stores/auth.js';
import AuthCard from '../components/AuthCard.vue';

const auth = useAuth();
const route = useRoute();
const router = useRouter();
const password = ref('');
const error = ref('');
async function submit() {
  error.value = '';
  try { await auth.reset(route.params.token, password.value); router.replace('/account'); } catch (e) { error.value = e.message; }
}
</script>

<template>
  <AuthCard title="Choose a new password">
    <form @submit.prevent="submit">
      <div v-if="error" class="alert error">{{ error }} <RouterLink v-if="/expired|invalid/.test(error)" to="/forgot">Get a new link</RouterLink></div>
      <div class="field"><label for="p">New password</label><input id="p" v-model="password" type="password" autocomplete="new-password" minlength="10" required /><p class="hint">At least 10 characters. You’ll be signed out everywhere else.</p></div>
      <button class="btn ink">Save and sign in</button>
    </form>
  </AuthCard>
</template>
