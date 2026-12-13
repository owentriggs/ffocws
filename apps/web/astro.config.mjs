// @ts-check
import { defineConfig } from 'astro/config';

// Static site. Every page lives under /cy/ or /en/ and never mixes languages.
export default defineConfig({
  site: 'https://example.com', // TODO: the real domain (open decision)
  i18n: {
    locales: ['cy', 'en'],
    defaultLocale: 'en',
    routing: { prefixDefaultLocale: true, redirectToDefaultLocale: false },
  },
});
