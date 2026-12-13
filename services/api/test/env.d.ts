declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    FIRMWARE: R2Bucket;
    CORS_ORIGINS: string;
    ACCESS_TEAM_DOMAIN: string;
    ACCESS_AUD: string;
    APP_URL: string;
    EMAIL_FROM: string;
    EMAIL_TRANSPORT: string;
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
  }
}
