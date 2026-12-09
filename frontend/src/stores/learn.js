// The open course, shared by the chapter view and the drill (focus) view so
// stepping between drills doesn't refetch. Refetched when media URLs are
// close to expiring or a video reports it expired.
import { defineStore } from 'pinia';
import { get, put } from '../api.js';

export const useLearn = defineStore('learn', {
  state: () => ({ course: null, key: '', completed: new Set(), error: null }),
  getters: {
    // Everything the drill player steps through, in course order.
    playable: (s) => (s.course ? s.course.chapters.flatMap((ch) => ch.blocks
      .filter((b) => (b.type === 'drill' || b.type === 'video') && b.data.video)
      .map((b) => ({ block: b, chapter: ch }))) : []),
    drillCount: (s) => (s.course ? s.course.chapters.flatMap((c) => c.blocks).filter((b) => b.type === 'drill').length : 0),
  },
  actions: {
    async load(slug, { draft = false, force = false } = {}) {
      const key = `${slug}|${draft}`;
      const fresh = this.course && this.key === key && new Date(this.course.mediaExpiresAt) > new Date();
      if (fresh && !force) return this.course;
      this.error = null;
      try {
        const c = await get(`/learn/courses/${slug}${draft ? '?draft=1' : ''}`);
        this.course = c;
        this.key = key;
        this.completed = new Set(c.completed);
      } catch (e) {
        this.error = e;
        this.course = null;
        throw e;
      }
      return this.course;
    },
    async toggle(blockId) {
      const done = !this.completed.has(blockId);
      // Optimistic: the checkmark flips immediately, reverts on failure.
      const next = new Set(this.completed);
      if (done) next.add(blockId); else next.delete(blockId);
      this.completed = next;
      try {
        await put(`/learn/courses/${this.course.slug}/progress/${blockId}`, { done });
      } catch (e) {
        const back = new Set(this.completed);
        if (done) back.delete(blockId); else back.add(blockId);
        this.completed = back;
        throw e;
      }
    },
  },
});
