import { defineStore } from 'pinia';
import { get, post, put } from '../api.js';

export const useAuth = defineStore('auth', {
  state: () => ({ user: null, needsSetup: false, loaded: false }),
  getters: {
    roles: (s) => s.user?.roles || [],
    isStaff: (s) => Boolean(s.user?.roles.length),
    isAdmin: (s) => Boolean(s.user?.roles.some((r) => r === 'admin' || r === 'superadmin')),
    isSuper: (s) => Boolean(s.user?.roles.includes('superadmin')),
  },
  actions: {
    async load() {
      const s = await get('/auth/state');
      this.user = s.user; this.needsSetup = s.needsSetup; this.loaded = true;
    },
    async login(email, password) { this.user = (await post('/auth/login', { email, password })).user; },
    async register(body) { this.user = (await post('/auth/register', body)).user; },
    async setup(body) { this.user = (await post('/auth/setup', body)).user; this.needsSetup = false; },
    async reset(token, password) { this.user = (await post('/auth/reset', { token, password })).user; },
    async claim(body) { this.user = (await post('/auth/claim', body)).user; },
    async acceptInvite(body) { this.user = (await post('/auth/invite', body)).user; },
    async updateProfile(body) { this.user = (await put('/auth/profile', body)).user; },
    async logout() { await post('/auth/logout'); this.user = null; },
  },
});
