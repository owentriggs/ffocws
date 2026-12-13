import type { users } from '@ffocws/db';

export type Env = {
  DB: D1Database;
  FIRMWARE: R2Bucket;
  /** Allowed browser origins (comma separated). Also the CSRF allow-list for cookie sign-in. */
  CORS_ORIGINS: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  /** Website base URL that email links open, e.g. "https://<domain>". Placeholder until the domain is bought. */
  APP_URL: string;
  /** Sender for Resend, e.g. "ffocws <hello@<domain>>". Placeholder until the domain is verified in Resend. */
  EMAIL_FROM: string;
  /** "resend" sends real email; "console" only logs it (local dev and tests). */
  EMAIL_TRANSPORT: string;
  /** Secret: `wrangler secret put RESEND_API_KEY` (and .dev.vars locally). */
  RESEND_API_KEY?: string;
};

export type UserRow = typeof users.$inferSelect;

/** How the caller proved who they are: a sign-in session (cookie or bearer) or a personal access token. */
export type AuthInfo = { kind: 'session' | 'pat'; id: string; via: 'cookie' | 'bearer' };

export type AppEnv = {
  Bindings: Env;
  Variables: { adminEmail?: string; user: UserRow; auth: AuthInfo };
};
