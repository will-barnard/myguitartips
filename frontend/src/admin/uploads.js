// Upload queue for the admin. Files go straight from the browser to R2 in
// 16 MB parts (presigned by the API), a few parts at a time, so a 2 GB
// video never passes through our server and a dropped part just retries.
// Leaving the page mid-upload abandons it (swept after 24h) — the
// beforeunload prompt in AdminLayout warns about that.
import { defineStore } from 'pinia';
import { post } from '../api.js';

const PARALLEL_FILES = 2;
const PARALLEL_PARTS = 3;

function putPart(url, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag');
        if (!etag) reject(new Error('Storage didn’t return an ETag — the bucket CORS rule must expose it (see README)'));
        else resolve(etag);
      } else reject(new Error(`Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading — check the bucket CORS rule allows this site'));
    xhr.send(blob);
  });
}

async function withRetry(fn, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; await new Promise((r) => setTimeout(r, 1000 * 2 ** i)); }
  }
  throw last;
}

let seq = 0;

export const useUploads = defineStore('uploads', {
  state: () => ({ items: [], version: 0, polling: false }),
  getters: {
    active: (s) => s.items.filter((i) => i.status === 'queued' || i.status === 'uploading'),
    busy: (s) => s.items.some((i) => i.status === 'queued' || i.status === 'uploading'),
  },
  actions: {
    add(files, { courseId = null, visibility = 'private', onReady = null } = {}) {
      const added = [...files].map((file) => ({
        key: ++seq, file, name: file.name, bytes: file.size, courseId, visibility,
        status: 'queued', progress: 0, assetId: null, error: '', onReady,
      }));
      this.items.unshift(...added);
      this.pump();
      return added;
    },
    clearFinished() {
      this.items = this.items.filter((i) => !['ready', 'failed', 'canceled'].includes(i.status));
    },
    pump() {
      const running = this.items.filter((i) => i.status === 'uploading').length;
      const next = this.items.filter((i) => i.status === 'queued').reverse().slice(0, Math.max(0, PARALLEL_FILES - running));
      for (const item of next) this.run(item);
    },
    async run(item) {
      const it = this.items.find((x) => x.key === item.key);
      it.status = 'uploading';
      try {
        const start = await post('/admin/media/uploads', {
          filename: it.file.name, contentType: it.file.type || 'application/octet-stream', bytes: it.file.size,
          courseId: it.courseId, visibility: it.visibility,
        });
        it.assetId = start.assetId;
        const loaded = new Array(start.parts.length).fill(0);
        const parts = [];
        let cursor = 0;
        const worker = async () => {
          while (cursor < start.parts.length) {
            const p = start.parts[cursor++];
            const blob = it.file.slice((p.partNumber - 1) * start.partSize, p.partNumber * start.partSize);
            const etag = await withRetry(() => putPart(p.url, blob, (n) => {
              loaded[p.partNumber - 1] = n;
              it.progress = loaded.reduce((a, b) => a + b, 0) / it.file.size;
            }));
            parts.push({ partNumber: p.partNumber, etag });
          }
        };
        await Promise.all(Array.from({ length: PARALLEL_PARTS }, worker));
        const done = await post(`/admin/media/${start.assetId}/complete`, { parts });
        it.progress = 1;
        it.status = done.status; // 'ready' (PDF) or 'processing'
        this.version++;
        if (it.status === 'ready') it.onReady?.(it.assetId);
        else this.poll();
      } catch (e) {
        it.status = 'failed';
        it.error = e.message;
        if (it.assetId) post(`/admin/media/${it.assetId}/abort`).catch(() => {});
      } finally {
        this.pump();
      }
    },
    // Encoding happens in the worker; poll until each file is ready.
    async poll() {
      if (this.polling) return;
      this.polling = true;
      try {
        for (;;) {
          const waiting = this.items.filter((i) => i.status === 'processing');
          if (!waiting.length) break;
          await new Promise((r) => setTimeout(r, 3000));
          const { assets } = await post('/admin/media/status', { ids: waiting.map((i) => i.assetId) }).catch(() => ({ assets: [] }));
          for (const a of assets) {
            const it = this.items.find((i) => i.assetId === a.id);
            if (!it || a.status === 'processing') continue;
            it.status = a.status;
            it.error = a.error || '';
            this.version++;
            if (a.status === 'ready') it.onReady?.(a.id);
          }
        }
      } finally {
        this.polling = false;
      }
    },
  },
});

export const ACCEPT = {
  video: 'video/*',
  image: 'image/jpeg,image/png,image/webp',
  pdf: 'application/pdf',
  any: 'video/*,image/jpeg,image/png,image/webp,application/pdf',
};
