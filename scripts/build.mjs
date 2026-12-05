import { spawnSync } from 'node:child_process';

const isWindows = process.platform === 'win32';
const buildOrder = [
  '@gahariel/schemas',
  '@gahariel/domain',
  '@gahariel/ui',
  '@gahariel/web',
  '@gahariel/api',
  '@gahariel/tests',
];

for (const pkg of buildOrder) {
  console.log(`[build] Building ${pkg}...`);
  const result = isWindows
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `pnpm --filter ${pkg} build`], { stdio: 'inherit' })
    : spawnSync('pnpm', ['--filter', pkg, 'build'], { stdio: 'inherit' });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
