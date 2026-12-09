<script setup>
// The header from Evan's mock: menu button left, logo, account button right.
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuth } from '../stores/auth.js';
import Icon from './Icon.vue';
import Wordmark from './Wordmark.vue';

const auth = useAuth();
const route = useRoute();
const router = useRouter();
const menu = ref(false);
const account = ref(false);
watch(() => route.fullPath, () => { menu.value = false; account.value = false; });

const links = [
  { to: '/', label: 'Home' },
  { to: '/lessons', label: 'Lessons' },
  { to: '/purchase', label: 'Purchase' },
  { to: '/news', label: 'News' },
  { to: '/help', label: 'Help' },
  { to: '/about', label: 'About' },
];

async function logout() {
  await auth.logout();
  router.push('/');
}
</script>

<template>
  <header class="site-header">
    <div class="wrap inner">
      <div class="menu-wrap">
        <button class="icon-btn" :aria-expanded="menu" aria-label="Menu" @click="menu = !menu; account = false">
          <Icon :name="menu ? 'x' : 'menu'" />
        </button>
        <nav v-if="menu" class="dropdown left" aria-label="Site">
          <RouterLink v-for="l in links" :key="l.to" :to="l.to">{{ l.label }}</RouterLink>
        </nav>
      </div>
      <RouterLink to="/" class="logo" aria-label="My Guitar Tips home"><Wordmark /></RouterLink>
      <nav class="inline-nav" aria-label="Main">
        <RouterLink to="/lessons">Lessons</RouterLink>
        <RouterLink to="/purchase">Purchase</RouterLink>
      </nav>
      <div class="spacer" />
      <div class="menu-wrap">
        <button class="icon-btn" :aria-expanded="account" aria-label="Account" @click="account = !account; menu = false">
          <Icon name="user" />
        </button>
        <nav v-if="account" class="dropdown right" aria-label="Account">
          <template v-if="auth.user">
            <span class="who">{{ auth.user.displayName || auth.user.email }}</span>
            <RouterLink to="/account">My lessons</RouterLink>
            <RouterLink v-if="auth.isStaff" to="/admin">Admin</RouterLink>
            <button type="button" @click="logout">Sign out</button>
          </template>
          <template v-else>
            <RouterLink :to="{ path: '/login', query: { next: route.fullPath } }">Sign in</RouterLink>
            <RouterLink to="/register">Create account</RouterLink>
          </template>
        </nav>
      </div>
    </div>
  </header>
</template>

<style scoped>
.site-header { background: var(--cyan); border-bottom: var(--line); position: sticky; top: 0; z-index: 20; }
.inner { display: flex; align-items: center; gap: 14px; height: 72px; }
.logo { text-decoration: none; color: var(--ink); }
.inline-nav { display: none; gap: 18px; margin-left: 18px; font-family: var(--font-head); }
.inline-nav a { text-decoration: none; }
.inline-nav a.router-link-active { text-decoration: underline; }
@media (min-width: 760px) { .inline-nav { display: flex; } }
.menu-wrap { position: relative; }
.dropdown {
  position: absolute; top: 56px; min-width: 220px;
  background: var(--paper); border: var(--line); border-radius: var(--radius); box-shadow: var(--shadow-lg);
  display: flex; flex-direction: column; padding: 6px; z-index: 30;
}
.dropdown.left { left: 0; }
.dropdown.right { right: 0; }
.dropdown a, .dropdown button {
  font: 500 1.05rem var(--font-head); text-decoration: none; text-align: left;
  padding: 10px 12px; border-radius: 6px; background: none; border: 0; cursor: pointer; color: var(--ink);
}
.dropdown a:hover, .dropdown button:hover { background: var(--cyan); }
.who { padding: 8px 12px; font-size: 0.85rem; color: var(--muted); border-bottom: 1px solid #bbb; margin-bottom: 4px; overflow-wrap: anywhere; }
</style>
