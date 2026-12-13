import { drizzle } from 'drizzle-orm/d1';
import { schema } from '@ffocws/db';

export const getDb = (d1: D1Database) => drizzle(d1, { schema });
export type Db = ReturnType<typeof getDb>;
