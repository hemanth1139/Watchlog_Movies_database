import { neon } from '@neondatabase/serverless';
import { loadEnv, requireEnv } from './lib/env.mjs';

const env = await loadEnv();
const databaseUrl = env.NEON_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl) requireEnv(env, ['NEON_DATABASE_URL or DATABASE_URL']);
const sql = neon(databaseUrl);

const movies = await sql`select id, title, type, created_at from movies`;
const logs = await sql`select key, value from app_state where key like 'watch-log:%'`;
const explicit = new Map();
for (const r of logs) {
  const id = r.key.slice('watch-log:'.length);
  const v = typeof r.value === 'string' ? JSON.parse(r.value) : r.value;
  explicit.set(id, v);
}
let withDate = 0, noEntry = 0, unwatched = 0, entryNoDate = 0;
for (const m of movies) {
  const e = explicit.get(m.id);
  if (e?.watchedDate) withDate++;
  else if (e?.unwatched) unwatched++;
  else if (e) entryNoDate++;
  else noEntry++;
}
console.log('movies:', movies.length);
console.log('explicit watchedDate:', withDate, '| entry w/o date:', entryNoDate, '| unwatched:', unwatched, '| no entry:', noEntry);
