import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const envPath = fileURLToPath(new URL('../../.env', import.meta.url));

function parseEnv(text) {
  return Object.fromEntries(text.split(/\r?\n/).flatMap((line) => {
    const value = line.trim();
    if (!value || value.startsWith('#')) return [];
    const separator = value.indexOf('=');
    if (separator < 0) return [];
    const key = value.slice(0, separator).trim();
    let contents = value.slice(separator + 1).trim();
    if ((contents.startsWith('"') && contents.endsWith('"')) || (contents.startsWith("'") && contents.endsWith("'"))) {
      contents = contents.slice(1, -1);
    }
    return [[key, contents]];
  }));
}

/**
 * Loads the repo-root .env file (if present) and merges it over process.env
 * without overwriting variables that are already set in the environment.
 * Returns a plain object with the effective values.
 */
export async function loadEnv() {
  let fileEnv = {};
  try {
    fileEnv = parseEnv(await readFile(envPath, 'utf8'));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  return { ...fileEnv, ...process.env };
}

/**
 * Exits with a clear message when any of the required variables is unset.
 * Accepts requireEnv(env, ['NAME', ...]) or requireEnv(['NAME', ...]).
 */
export function requireEnv(envOrNames, names) {
  const env = Array.isArray(envOrNames) ? process.env : (envOrNames ?? process.env);
  const required = Array.isArray(envOrNames) ? envOrNames : (names ?? []);
  const missing = required.filter((name) => {
    const value = env[name];
    return value === undefined || value === '';
  });
  if (missing.length) {
    console.error(`Missing required environment variable(s): ${missing.join(', ')}.`);
    console.error('Set them in .env or in the environment, then re-run.');
    process.exit(1);
  }
}
