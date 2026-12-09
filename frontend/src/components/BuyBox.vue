<script setup>
// Products for a course. Checkout is phase 2: the button asks the API,
// which answers 501 with a plain-English "not open yet".
import { ref } from 'vue';
import { post, money, KIND_LABELS } from '../api.js';

defineProps({ products: { type: Array, default: () => [] } });
const message = ref('');
async function buy(p) {
  message.value = '';
  try {
    await post('/store/checkout', { items: [{ productId: p.id, qty: 1 }] });
  } catch (e) {
    message.value = e.status === 501 ? 'Online checkout opens soon. Want it now? Get in touch through the Help page.' : e.message;
  }
}
</script>

<template>
  <div class="buy">
    <div v-for="p in products" :key="p.id" class="option card">
      <div class="info">
        <span class="chip">{{ KIND_LABELS[p.kind] }}</span>
        <h3>{{ p.title }}</h3>
        <p v-if="p.description" class="small">{{ p.description }}</p>
        <p v-if="p.kind !== 'bundle'" class="small muted">Includes the full online lesson series.</p>
      </div>
      <div class="price-col">
        <div class="price">
          <s v-if="p.compareAtCents" class="muted small">{{ money(p.compareAtCents) }}</s>
          {{ money(p.priceCents) }}
        </div>
        <button class="btn primary" :disabled="!p.inStock" @click="buy(p)">{{ p.inStock ? 'Buy' : 'Sold out' }}</button>
      </div>
    </div>
    <div v-if="message" class="alert warn">{{ message }}</div>
  </div>
</template>

<style scoped>
.buy { display: grid; gap: 14px; }
.option { display: flex; gap: 16px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.option h3 { margin: 6px 0 2px; }
.option p { margin: 0; }
.info { flex: 1 1 240px; }
.price-col { display: flex; align-items: center; gap: 14px; }
.price { font: 500 1.5rem var(--font-head); }
</style>
