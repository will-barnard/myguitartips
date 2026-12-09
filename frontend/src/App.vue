<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import SiteHeader from './components/SiteHeader.vue';
import SiteFooter from './components/SiteFooter.vue';

const route = useRoute();
// The admin has its own chrome.
const isAdmin = computed(() => route.path.startsWith('/admin'));
</script>

<template>
  <SiteHeader />
  <main :class="{ 'admin-main': isAdmin }">
    <RouterView />
  </main>
  <SiteFooter v-if="!isAdmin" />
</template>

<style>
main { min-height: calc(100vh - 72px - 160px); }
.admin-main { min-height: calc(100vh - 72px); }
</style>
