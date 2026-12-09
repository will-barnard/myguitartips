<script setup>
import { ref, onMounted, watch } from 'vue';
import { get, post, put, fmtDate } from '../api.js';
import { useAuth } from '../stores/auth.js';

const auth = useAuth();
const users = ref([]);
const invites = ref([]);
const q = ref('');
const staffOnly = ref(false);
const invite = ref({ email: '', roles: ['teacher'] });
const msg = ref('');
const error = ref('');
const bioFor = ref(null);

async function load() {
  const r = await get(`/admin/users?q=${encodeURIComponent(q.value)}${staffOnly.value ? '&staff=1' : ''}`);
  users.value = r.users; invites.value = r.invites;
}
onMounted(load);
let t;
watch([q, staffOnly], () => { clearTimeout(t); t = setTimeout(load, 250); });

async function sendInvite() {
  msg.value = ''; error.value = '';
  try {
    const r = await post('/admin/users/invite', invite.value);
    msg.value = r.added ? `${r.email} already had an account — roles added.` : `Invite emailed to ${r.email}. If it doesn’t arrive, send them this link: ${r.link}`;
    invite.value.email = '';
    await load();
  } catch (e) { error.value = e.message; }
}
async function toggleRole(u, role) {
  const roles = u.roles.includes(role) ? u.roles.filter((r) => r !== role) : [...u.roles, role];
  try { u.roles = (await put(`/admin/users/${u.id}/roles`, { roles })).roles; } catch (e) { error.value = e.message; }
}
async function toggleDisabled(u) {
  if (!u.disabled_at && !confirm(`Disable ${u.email}? They’re signed out everywhere and can’t sign in.`)) return;
  try { Object.assign(u, await put(`/admin/users/${u.id}/disabled`, { disabled: !u.disabled_at })); } catch (e) { error.value = e.message; }
}
async function saveBio() {
  try { await put(`/admin/users/${bioFor.value.id}/teacher`, bioFor.value); bioFor.value = null; msg.value = 'Teacher profile saved. Republish their courses to update the name shown there.'; await load(); } catch (e) { error.value = e.message; }
}
</script>

<template>
  <div class="admin-page">
    <h1>People</h1>
    <div v-if="msg" class="alert ok" style="overflow-wrap:anywhere">{{ msg }}</div>
    <div v-if="error" class="alert error">{{ error }}</div>

    <form class="panel" @submit.prevent="sendInvite">
      <h2>Invite staff</h2>
      <div class="row">
        <input v-model="invite.email" type="email" placeholder="email@example.com" required style="max-width:320px" />
        <label class="check"><input v-model="invite.roles" type="checkbox" value="teacher" /> Teacher</label>
        <label v-if="auth.isSuper" class="check"><input v-model="invite.roles" type="checkbox" value="admin" /> Admin</label>
        <button class="btn primary small" :disabled="!invite.roles.length">Send invite</button>
      </div>
      <p class="hint">Teachers manage their own courses, prices and access. Admins manage everything except system settings{{ auth.isSuper ? '' : ' (only the superadmin can invite admins)' }}.</p>
      <ul v-if="invites.length" class="small"><li v-for="i in invites" :key="i.email + i.created_at">{{ i.email }} — {{ (i.roles || []).join(' + ') }}, invited {{ fmtDate(i.created_at) }}, not accepted yet</li></ul>
    </form>

    <div class="toolbar">
      <input v-model="q" type="search" placeholder="Search name or email" style="max-width:300px" />
      <label class="check"><input v-model="staffOnly" type="checkbox" /> Staff only</label>
    </div>
    <table class="grid">
      <thead><tr><th>Person</th><th>Roles</th><th>Courses</th><th>Joined</th><th>Last seen</th><th></th></tr></thead>
      <tbody>
        <tr v-for="u in users" :key="u.id" :style="u.disabled_at ? 'opacity:.55' : ''">
          <td><strong>{{ u.display_name || '—' }}</strong><div class="small">{{ u.email }}<span v-if="!u.email_verified_at" class="muted"> · unconfirmed</span></div></td>
          <td>
            <span v-if="u.roles.includes('superadmin')" class="status published">superadmin</span>
            <template v-else>
              <label class="check small"><input type="checkbox" :checked="u.roles.includes('teacher')" @change="toggleRole(u, 'teacher')" /> teacher</label>
              <label class="check small"><input type="checkbox" :checked="u.roles.includes('admin')" :disabled="!auth.isSuper" @change="toggleRole(u, 'admin')" /> admin</label>
            </template>
          </td>
          <td>{{ u.course_count }}</td>
          <td class="small">{{ fmtDate(u.created_at) }}</td>
          <td class="small">{{ fmtDate(u.last_seen_at) }}</td>
          <td><div class="row nowrap">
            <button v-if="u.roles.includes('teacher')" class="btn small ghost" @click="bioFor = { id: u.id, displayName: u.teacher_name || u.display_name, bio: u.teacher_bio || '' }">Profile</button>
            <button v-if="!u.roles.includes('superadmin')" class="btn small ghost" @click="toggleDisabled(u)">{{ u.disabled_at ? 'Enable' : 'Disable' }}</button>
          </div></td>
        </tr>
      </tbody>
    </table>

    <div v-if="bioFor" class="modal-back" @click.self="bioFor = null">
      <form class="modal" @submit.prevent="saveBio">
        <h2>Teacher profile</h2>
        <div class="field"><label>Name on courses</label><input v-model="bioFor.displayName" type="text" /></div>
        <div class="field"><label>Short bio</label><textarea v-model="bioFor.bio" rows="5" /></div>
        <div class="row"><button class="btn primary">Save</button><button type="button" class="btn" @click="bioFor = null">Cancel</button></div>
      </form>
    </div>
  </div>
</template>
