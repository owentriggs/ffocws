// @ts-check
import { defineConfig } from 'astro/config';

// Static site. Every page lives under /cy/ or /en/ and never mixes languages.
export default defineConfig({
  site: 'https://ffocws-web.pages.dev', // Testing address. TODO: the real domain (open decision)
  i18n: {
    locales: ['cy', 'en'],
    defaultLocale: 'en',
    routing: { prefixDefaultLocale: true, redirectToDefaultLocale: false },
  },
  // Local API (wrangler dev) for /api calls during development. Deployed, functions/api does this.
  vite: {
    server: {
      proxy: { '/api': { target: 'http://localhost:8787', rewrite: (p) => p.replace(/^\/api/, '') } },
    },
  },
});
