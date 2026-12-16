import type { D1Database } from '@cloudflare/workers-types';
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import * as schema from './schema.ts';

export type VaramDb = DrizzleD1Database<typeof schema>;

export function createDb(d1: D1Database): VaramDb {
  return drizzle(d1 as unknown as Parameters<typeof drizzle>[0], { schema }) as VaramDb;
}
