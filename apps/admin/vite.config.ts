import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  // ADMIN_API_URL (in .env.local) points local admin at another API; staff sign in as usual.
  const env = loadEnv(mode, import.meta.dirname, '')
  const apiUrl = env.ADMIN_API_URL?.trim() || 'http://localhost:8787'

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': path.resolve(import.meta.dirname, './src') },
    },
    server: {
      port: 5173,
      // Local API (wrangler dev) for /api calls during development.
      proxy: {
        '/api': {
          target: apiUrl,
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/api/, ''),
        },
      },
    },
  }
})
