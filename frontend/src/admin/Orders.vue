<script setup>
// PHASE 3 SEAM: the fulfillment queue. Lists orders (none until checkout
// ships in phase 2); ship / packing slip / Pirate Ship export return 501.
import { ref, onMounted } from 'vue';
import { get, money, fmtDateTime } from '../api.js';

const orders = ref([]);
const shipping = ref(null);
onMounted(async () => {
  [orders.value, shipping.value] = await Promise.all([get('/admin/orders').then((r) => r.orders), get('/admin/orders/shipping')]);
});
</script>

<template>
  <div class="admin-page">
    <h1>Orders</h1>
    <div class="alert warn">
      <strong>Coming in phases 2–3.</strong> Orders appear here once checkout is live. The fulfillment tools come with printed books:
      a queue of paid, unshipped orders, packing slips, a Pirate Ship CSV export, “mark shipped” with tracking (which emails the buyer),
      and low-stock alerts.
    </div>
    <p v-if="!orders.length" class="empty-state">No orders yet.</p>
    <table v-else class="grid">
      <thead><tr><th>#</th><th>Email</th><th>Status</th><th>Total</th><th>When</th></tr></thead>
      <tbody><tr v-for="o in orders" :key="o.id"><td>{{ o.number }}</td><td>{{ o.email }}</td><td><span class="status" :class="o.status">{{ o.status }}</span></td><td>{{ money(o.total_cents) }}</td><td class="small">{{ fmtDateTime(o.created_at) }}</td></tr></tbody>
    </table>
    <div v-if="shipping" class="panel" style="margin-top:20px">
      <h2>Shipping zones (seeded)</h2>
      <p class="small muted">US only for now. Rates for the “{{ shipping.profiles.map((p) => p.name).join(', ') }}” profile get filled in with phase 3.</p>
      <ul class="small"><li v-for="z in shipping.zones" :key="z.id"><strong>{{ z.name }}</strong> — {{ z.regions.length }} states/regions</li></ul>
    </div>
  </div>
</template>
