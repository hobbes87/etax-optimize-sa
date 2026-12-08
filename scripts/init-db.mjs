import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.DATABASE_URL;
if (!url?.startsWith('file:') || url.includes('?')) {
  throw new Error('Set DATABASE_URL to a SQLite file in .env.');
}
const schemaDir = fileURLToPath(new URL('../prisma/', import.meta.url));
const database = new DatabaseSync(resolve(schemaDir, url.slice(5)));
try {
  database.exec('PRAGMA foreign_keys = ON; BEGIN;');
  database.exec(readFileSync(new URL('../prisma/sqlite-init.sql', import.meta.url), 'utf8'));
  database.exec('COMMIT;');
  console.log('SQLite database initialized.');
} finally {
  database.close();
}

