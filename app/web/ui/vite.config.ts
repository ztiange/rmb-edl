import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 开发期 /api 代理到后端（本机 8080 被 Docker 占用，后端开发端口 8081）
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_TARGET ?? 'http://localhost:8081',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
  },
});