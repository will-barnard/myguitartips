<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { get, post, put, fmtDate } from '../api.js';
import { useAuth } from '../stores/auth.js';

const auth = useAuth();
const router = useRouter();
const courses = ref([]);
const title = ref('');
const error = ref('');

async function load() { courses.value = (await get('/admin/courses')).courses; }
onMounted(load);

async function create() {
  error.value = '';
  try {
    const c = await post('/admin/courses', { title: title.value });
    router.push(`/admin/courses/${c.id}`);
  } catch (e) { error.value = e.message; }
}
async function move(i, d) {
  const list = [...courses.value];
  [list[i], list[i + d]] = [list[i + d], list[i]];
  courses.value = list;
  await put('/admin/courses/order', { ids: list.map((c) => c.id) });
}
</script>

<template>
  <div class="admin-page">
    <h1>Courses</h1>
    <div v-if="error" class="alert error">{{ error }}</div>
    <form class="toolbar" @submit.prevent="create">
      <input v-model="title" type="text" placeholder="New course title, e.g. Fretboard Boosters" style="max-width:420px" required />
      <button class="btn primary">Create course</button>
    </form>
    <p v-if="!courses.length" class="empty-state">No courses yet{{ auth.isAdmin ? '' : ' that you teach' }}.</p>
    <table v-else class="grid">
      <thead><tr><th v-if="auth.isAdmin" style="width:70px">Order</th><th>Course</th><th>Status</th><th>Teachers</th><th>Chapters</th><th>Students</th></tr></thead>
      <tbody>
        <tr v-for="(c, i) in courses" :key="c.id" :data-accent="c.accent">
          <td v-if="auth.isAdmin">
            <button class="btn small ghost" :disabled="i === 0" aria-label="Move up" @click="move(i, -1)">↑</button>
            <button class="btn small ghost" :disabled="i === courses.length - 1" aria-label="Move down" @click="move(i, 1)">↓</button>
          </td>
          <td>
            <span class="swatch" />
            <RouterLink :to="`/admin/courses/${c.id}`"><strong>{{ c.title }}</strong></RouterLink>
            <div class="small muted">{{ c.subtitle }}</div>
          </td>
          <td>
            <span class="status" :class="c.status">{{ c.status }}</span>
            <div v-if="c.hasUnpublishedChanges" class="small muted">unpublished edits</div>
            <div v-else-if="c.published_at" class="small muted">{{ fmtDate(c.published_at) }}</div>
          </td>
          <td class="small">{{ c.teachers.map((t) => t.name).join(', ') || '—' }}</td>
          <td>{{ c.chapter_count }}</td>
          <td>{{ c.student_count }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.swatch { display: inline-block; width: 12px; height: 12px; border: 1.5px solid var(--ink); border-radius: 3px; background: var(--accent); margin-right: 8px; vertical-align: -1px; }
</style>
