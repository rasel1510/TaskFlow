const { spawnSync } = require('node:child_process');
const path = require('node:path');

if (process.env.VERCEL !== '1' || process.env.VERCEL_ENV !== 'production') {
  process.exit(0);
}

if (!process.env.DATABASE_URL || !process.env.DIRECT_URL) {
  throw new Error('The Vercel production database connection is required to deploy the FlowAi schema.');
}

const database = new URL(process.env.DATABASE_URL);
const direct = new URL(process.env.DIRECT_URL);
const endpoint = url => url.hostname.replace(/-pooler(?=\.)/, '');
if (endpoint(database) !== endpoint(direct) || database.pathname !== direct.pathname) {
  throw new Error('The production runtime and schema deployment must target the same database.');
}

const root = path.resolve(__dirname, '..');
const result = spawnSync(process.execPath, [
  require.resolve('prisma/build/index.js'),
  'db', 'execute', '--schema', path.join(root, 'prisma/schema.prisma'),
  '--file', path.join(root, 'prisma/deploy/flowai-history.sql'),
], { cwd: root, stdio: 'inherit' });

if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
console.log('FlowAi production schema verified.');
