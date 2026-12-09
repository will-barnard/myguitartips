<script setup>
// "Purchase page" from the design doc: every course's buying options in one place.
import { ref, onMounted } from 'vue';
import { get } from '../api.js';
import BuyBox from '../components/BuyBox.vue';

const courses = ref(null);
const bundles = ref([]);
onMounted(async () => {
  const { courses: list } = await get('/site/catalog');
  courses.value = list;
  const seen = new Map();
  for (const c of list) for (const p of c.products) if (p.kind === 'bundle') seen.set(p.id, p);
  bundles.value = [...seen.values()];
});
</script>

<template>
  <div class="wrap page">
    <h1>Purchase</h1>
    <p class="lede">Buy the printed book or the PDF — either one comes with the full online lesson series for that book.</p>
    <div v-if="!courses" class="muted"><span class="spinner" /> Loading…</div>
    <template v-else>
      <section v-if="bundles.length" class="section">
        <h2>Bundles</h2>
        <BuyBox :products="bundles" />
      </section>
      <section v-for="c in courses" :key="c.id" class="section" :data-accent="c.accent">
        <div class="row"><h2>{{ c.title }}</h2><span class="spacer" /><RouterLink :to="`/lessons/${c.slug}`">See what’s inside →</RouterLink></div>
        <BuyBox v-if="c.products.filter((p) => p.kind !== 'bundle').length" :products="c.products.filter((p) => p.kind !== 'bundle')" />
        <p v-else class="muted">Not on sale yet.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.page { padding-top: 40px; max-width: 900px; }
.lede { font-size: 1.15rem; }
.section { margin-top: 40px; }
.section h2 { margin: 0; }
.section .row { margin-bottom: 14px; }
</style>
