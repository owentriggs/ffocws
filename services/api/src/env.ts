export type Env = {
  DB: D1Database;
  FIRMWARE: R2Bucket;
  CORS_ORIGINS: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
};

export type AppEnv = { Bindings: Env; Variables: { adminEmail?: string } };
