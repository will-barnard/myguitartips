<script setup>
// First visit only: the first account becomes superadmin. The API refuses
// this once any account exists.
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuth } from '../stores/auth.js';
import AuthCard from '../components/AuthCard.vue';

const auth = useAuth();
const router = useRouter();
const form = ref({ displayName: '', email: '', password: '' });
const error = ref('');
async function submit() {
  error.value = '';
  try { await auth.setup(form.value); router.replace('/admin'); } catch (e) { error.value = e.message; }
}
</script>

<template>
  <AuthCard title="Set up the site">
    <p v-if="!auth.needsSetup" class="alert ok">Setup is done. <RouterLink to="/login">Sign in</RouterLink></p>
    <form v-else @submit.prevent="submit">
      <p>This first account becomes the <strong>superadmin</strong>. Invite admins and teachers from the admin once you’re in.</p>
      <div v-if="error" class="alert error">{{ error }}</div>
      <div class="field"><label for="n">Name</label><input id="n" v-model="form.displayName" type="text" /></div>
      <div class="field"><label for="e">Email</label><input id="e" v-model="form.email" type="email" required /></div>
      <div class="field"><label for="p">Password</label><input id="p" v-model="form.password" type="password" minlength="10" required /></div>
      <button class="btn ink">Create superadmin</button>
    </form>
  </AuthCard>
</template>
