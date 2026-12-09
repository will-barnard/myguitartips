import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// Dev: run the backend on :3001 with PUBLIC_URL=http://localhost:5173.
export default defineConfig({
  plugins: [vue()],
  server: {
    host: true,
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: false } },
  },
  build: {
    rollupOptions: {
      output: {
        // TipTap is admin-only; keep it out of the student bundle.
        manualChunks: (id) => (id.includes('@tiptap') || id.includes('prosemirror') ? 'editor' : undefined),
      },
    },
  },
});
