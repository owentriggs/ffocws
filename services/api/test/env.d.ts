declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    FIRMWARE: R2Bucket;
    CORS_ORIGINS: string;
    STAFF_SETUP_TOKEN?: string;
    APP_URL: string;
    EMAIL_FROM: string;
    EMAIL_TRANSPORT: string;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
