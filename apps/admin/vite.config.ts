import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  // ADMIN_ACCESS_JWT (in .env.local, never committed) stands in for the Cloudflare Access header
  // that production adds, so local /admin/* calls pass the API's Access check. See README.md.
  const env = loadEnv(mode, import.meta.dirname, '')
  const accessJwt = env.ADMIN_ACCESS_JWT?.trim()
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
          headers: accessJwt ? { 'Cf-Access-Jwt-Assertion': accessJwt } : undefined,
        },
      },
    },
  }
})
