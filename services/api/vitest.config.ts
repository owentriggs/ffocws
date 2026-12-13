import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, 'migrations'));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            EMAIL_TRANSPORT: 'console',
            APP_URL: 'http://web.test',
            CORS_ORIGINS: 'http://web.test',
            ACCESS_TEAM_DOMAIN: 'https://team.test.cloudflareaccess.com',
            ACCESS_AUD: 'test-aud',
          },
        },
      }),
    ],
    test: { setupFiles: ['./test/apply-migrations.ts'] },
  };
});
