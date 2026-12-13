import type { staffUsers, users } from '@ffocws/db';

export type Env = {
  DB: D1Database;
  FIRMWARE: R2Bucket;
  /** Allowed browser origins (comma separated). Also the CSRF allow-list for cookie sign-in. */
  CORS_ORIGINS: string;
  /**
   * Secret: `wrangler secret put STAFF_SETUP_TOKEN`. Needed once, to create the first owner on the
   * admin sign-in page; setup closes for good as soon as one staff account exists.
   */
  STAFF_SETUP_TOKEN?: string;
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
export type StaffRow = typeof staffUsers.$inferSelect;

/** How the caller proved who they are: a sign-in session (cookie or bearer) or a personal access token. */
export type AuthInfo = { kind: 'session' | 'pat'; id: string; via: 'cookie' | 'bearer' };

export type AppEnv = {
  Bindings: Env;
  /** `staff` and `adminEmail` are set on /admin/* by requireStaff (middleware/staff.ts). */
  Variables: { adminEmail?: string; staff?: StaffRow; user: UserRow; auth: AuthInfo };
};
