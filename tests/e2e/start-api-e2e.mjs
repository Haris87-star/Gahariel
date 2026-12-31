import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';

const apiDir = path.resolve('apps/api');
const persistDir = path.join(apiDir, '.wrangler', 'e2e-state');

fs.rmSync(persistDir, { recursive: true, force: true });
fs.mkdirSync(persistDir, { recursive: true });

const FOUNDER_TOKEN = 'e2e-founder-bootstrap-token-2026';
const TESTER_CODE = 'e2e-tester-code-2026';

const founderHash = crypto.createHash('sha256').update(FOUNDER_TOKEN).digest('hex');
const testerHash = crypto.createHash('sha256').update(TESTER_CODE).digest('hex');

console.log('[e2e-api] Applying fresh local D1 migrations...');
execSync(
  `pnpm exec wrangler d1 migrations apply nirmaan-nexus-local --local --persist-to .wrangler/e2e-state`,
  {
    cwd: apiDir,
    stdio: 'inherit',
  },
);

console.log('[e2e-api] Starting wrangler dev with isolated D1 state...');
const child = spawn(
  process.platform === 'win32' ? 'cmd.exe' : 'pnpm',
  process.platform === 'win32'
    ? [
        '/d',
        '/s',
        '/c',
        `pnpm exec wrangler dev --port 8787 --ip 127.0.0.1 --persist-to .wrangler/e2e-state --var REGISTRATION_MODE:open --var FOUNDER_BOOTSTRAP_TOKEN_SHA256:${founderHash} --var TESTER_ACCESS_CODE_SHA256:${testerHash}`,
      ]
    : [
        'exec',
        'wrangler',
        'dev',
        '--port',
        '8787',
        '--ip',
        '127.0.0.1',
        '--persist-to',
        '.wrangler/e2e-state',
        '--var',
        'REGISTRATION_MODE:open',
        '--var',
        `FOUNDER_BOOTSTRAP_TOKEN_SHA256:${founderHash}`,
        '--var',
        `TESTER_ACCESS_CODE_SHA256:${testerHash}`,
      ],
  {
    cwd: apiDir,
    stdio: 'inherit',
  },
);

function shutdown() {
  child.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
child.on('exit', (code) => {
  process.exit(code ?? 0);
});
