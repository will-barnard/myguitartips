<script setup>
// What's for sale and what each thing unlocks. Every product unlocks the
// course(s) it's tied to — a printed book unlocks its lessons too.
import { ref, computed, onMounted } from 'vue';
import { get, post, put, money, toCents, toDollars, KIND_LABELS } from '../api.js';
import { useAuth } from '../stores/auth.js';

const auth = useAuth();
const products = ref([]);
const courses = ref([]);
const profiles = ref([]);
const editing = ref(null);
const error = ref('');
const msg = ref('');

async function load() {
  const [p, c] = await Promise.all([get('/admin/products'), get('/admin/courses')]);
  products.value = p.products;
  profiles.value = p.shippingProfiles;
  courses.value = c.courses;
}
onMounted(() => load().catch((e) => { error.value = e.message; }));

const courseTitle = (id) => courses.value.find((c) => c.id === id)?.title || `Course #${id}`;

function startNew(kind = 'course') {
  editing.value = { id: null, kind, title: '', description: '', price: '', compareAt: '', status: 'draft', courseIds: [], lowStockAt: '', weightOz: '', shippingProfileId: profiles.value[0]?.id || null, stock: 0 };
}
function edit(p) {
  editing.value = {
    id: p.id, kind: p.kind, title: p.title, description: p.description, price: toDollars(p.price_cents),
    compareAt: toDollars(p.compare_at_cents), status: p.status, courseIds: [...p.course_ids],
    lowStockAt: p.low_stock_at ?? '', weightOz: p.weight_oz ?? '', shippingProfileId: p.shipping_profile_id, stock: p.stock_on_hand, readOnly: p.readOnly,
  };
}

async function save() {
  error.value = ''; msg.value = '';
  const e = editing.value;
  const priceCents = toCents(e.price);
  if (Number.isNaN(priceCents)) { error.value = 'Enter a price, like 29 or 29.99'; return; }
  const compareAtCents = e.compareAt === '' ? null : toCents(e.compareAt);
  const body = {
    kind: e.kind, title: e.title, description: e.description, priceCents, compareAtCents, status: e.status, courseIds: e.courseIds,
    ...(e.kind === 'physical_book' ? { lowStockAt: e.lowStockAt === '' ? null : Number(e.lowStockAt), weightOz: e.weightOz, shippingProfileId: e.shippingProfileId } : {}),
  };
  try {
    const out = e.id ? await put(`/admin/products/${e.id}`, body) : await post('/admin/products', body);
    if (e.kind === 'physical_book' && Number(e.stock) !== Number(out.stock_on_hand ?? 0)) {
      await put(`/admin/products/${out.id}/stock`, { count: Number(e.stock), note: 'Set from products page' });
    }
    editing.value = null;
    msg.value = 'Saved.';
    await load();
  } catch (err) { error.value = err.message; }
}

const lowStock = computed(() => products.value.filter((p) => p.kind === 'physical_book' && p.low_stock_at != null && p.stock_on_hand <= p.low_stock_at));
</script>

<template>
  <div class="admin-page">
    <h1>Products &amp; prices</h1>
    <div class="alert warn small">Checkout opens in phase 2 (once Stripe is connected). You can set everything up now; prices show on the site with a “coming soon” buy button.</div>
    <div v-if="msg" class="alert ok">{{ msg }}</div>
    <div v-if="error" class="alert error">{{ error }}</div>
    <div v-for="p in lowStock" :key="p.id" class="alert warn">Low stock: <strong>{{ p.title }}</strong> — {{ p.stock_on_hand }} left.</div>

    <div class="toolbar">
      <button class="btn small primary" @click="startNew('course')">+ Online lessons</button>
      <button class="btn small" @click="startNew('digital_book')">+ PDF book</button>
      <button class="btn small" @click="startNew('physical_book')">+ Printed book</button>
      <button v-if="auth.isAdmin" class="btn small" @click="startNew('bundle')">+ Bundle</button>
    </div>

    <form v-if="editing" class="panel" @submit.prevent="save">
      <h2>{{ editing.id ? 'Edit' : 'New' }} {{ KIND_LABELS[editing.kind].toLowerCase() }}</h2>
      <p v-if="editing.readOnly" class="alert warn small">This unlocks a course you don’t teach, so only an admin can change it.</p>
      <div class="two-col">
        <div>
          <div class="field"><label>Name shown to buyers</label><input v-model="editing.title" type="text" required placeholder="Most Useful Triads — printed book" /></div>
          <div class="field"><label>Description (optional)</label><textarea v-model="editing.description" rows="3" /></div>
          <div class="row">
            <div class="field" style="width:140px"><label>Price ($)</label><input v-model="editing.price" type="text" inputmode="decimal" required /></div>
            <div class="field" style="width:160px"><label>“Was” price ($)</label><input v-model="editing.compareAt" type="text" inputmode="decimal" placeholder="optional" /></div>
            <div class="field" style="width:160px"><label>Status</label>
              <select v-model="editing.status"><option value="draft">Draft (hidden)</option><option value="active">On sale</option><option value="archived">Archived</option></select>
            </div>
          </div>
        </div>
        <div>
          <div class="field">
            <label>{{ editing.kind === 'bundle' ? 'Courses in this bundle' : 'Unlocks the lessons for' }}</label>
            <label v-for="c in courses" :key="c.id" class="check">
              <input v-if="editing.kind === 'bundle'" v-model="editing.courseIds" type="checkbox" :value="c.id" />
              <input v-else type="radio" :checked="editing.courseIds[0] === c.id" @change="editing.courseIds = [c.id]" />
              {{ c.title }}
            </label>
          </div>
          <template v-if="editing.kind === 'physical_book'">
            <div class="row">
              <div class="field" style="width:130px"><label>In stock</label><input v-model="editing.stock" type="number" min="0" /></div>
              <div class="field" style="width:150px"><label>Warn below</label><input v-model="editing.lowStockAt" type="number" min="0" placeholder="e.g. 5" /></div>
              <div class="field" style="width:130px"><label>Weight (oz)</label><input v-model="editing.weightOz" type="text" inputmode="decimal" /></div>
            </div>
            <div class="field"><label>Shipping profile</label>
              <select v-model="editing.shippingProfileId"><option v-for="s in profiles" :key="s.id" :value="s.id">{{ s.name }}</option></select>
              <p class="hint">Rates per zone are set with fulfillment in phase 3.</p>
            </div>
          </template>
        </div>
      </div>
      <div class="row"><button class="btn primary" :disabled="editing.readOnly">Save</button><button type="button" class="btn" @click="editing = null">Cancel</button></div>
    </form>

    <p v-if="!products.length" class="empty-state">Nothing for sale yet.</p>
    <table v-else class="grid">
      <thead><tr><th>Product</th><th>Kind</th><th>Unlocks</th><th>Price</th><th>Stock</th><th>Status</th><th></th></tr></thead>
      <tbody>
        <tr v-for="p in products" :key="p.id">
          <td><strong>{{ p.title }}</strong></td>
          <td class="small">{{ KIND_LABELS[p.kind] }}</td>
          <td class="small">{{ p.course_ids.map(courseTitle).join(', ') }}</td>
          <td>{{ money(p.price_cents) }}<div v-if="p.compare_at_cents" class="small muted"><s>{{ money(p.compare_at_cents) }}</s></div></td>
          <td>{{ p.kind === 'physical_book' ? p.stock_on_hand : '—' }}</td>
          <td><span class="status" :class="p.status">{{ p.status }}</span></td>
          <td><button class="btn small" @click="edit(p)">Edit</button></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
