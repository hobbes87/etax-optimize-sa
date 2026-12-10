import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const schema = 'prisma/schema.prisma';
const sandboxSchema = 'prisma/.sandbox.prisma';
const sqlite = process.env.DATABASE_URL?.startsWith('file:');
const hosted = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
if (sqlite && (hosted || process.env.ETAX_SANDBOX !== 'true')) {
  throw new Error('SQLite is available only in the local sandbox.');
}

try {
  if (sqlite) {
    writeFileSync(sandboxSchema, readFileSync(schema, 'utf8').replace('provider = "postgresql"', 'provider = "sqlite"'));
  }
  const result = spawnSync(process.execPath, [
    'node_modules/prisma/build/index.js', 'generate', '--schema', sqlite ? sandboxSchema : schema,
  ], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (sqlite) rmSync(sandboxSchema, { force: true });
}
