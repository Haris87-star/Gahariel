import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';

/**
 * Starts local API (Wrangler dev on :8787) and Web (Vite dev on :5173) concurrently
 * without relying on POSIX-only shell operators so Windows PowerShell runs cleanly.
 */
function startService(name, filter) {
  const child = isWindows
    ? spawn('cmd.exe', ['/d', '/s', '/c', `pnpm --filter ${filter} dev`], {
        stdio: 'inherit',
        env: process.env,
      })
    : spawn('pnpm', ['--filter', filter, 'dev'], {
        stdio: 'inherit',
        env: process.env,
      });

  child.on('exit', (code, signal) => {
    if (signal !== 'SIGINT' && signal !== 'SIGTERM' && code && code !== 0) {
      console.error(`[dev] ${name} exited with code ${code}`);
    }
  });

  return child;
}

console.log('[dev] Starting Nirmaan Nexus local stack:');
console.log('[dev]   API -> http://127.0.0.1:8787/api/v1/health');
console.log('[dev]   Web -> http://127.0.0.1:5173');

const apiProc = startService('api', '@gahariel/api');
const webProc = startService('web', '@gahariel/web');

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[dev] Received ${signal}, stopping local services...`);
  for (const proc of [webProc, apiProc]) {
    if (proc && !proc.killed) {
      proc.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(0), 400);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
