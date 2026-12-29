import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_SCRIPT = path.join(__dirname, 'local-worker.mjs');
const IS_WINDOWS = process.platform === 'win32';
const forwardArgs = process.argv.slice(2);

function runWorker(args) {
  return spawnSync(process.execPath, [WORKER_SCRIPT, ...args], {
    stdio: 'pipe',
    encoding: 'utf8',
    windowsHide: true,
  });
}

function stopTree(pid) {
  if (!pid) return;
  if (IS_WINDOWS) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  } else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already exited.
    }
  }
}

console.log('[dev] Ensuring Gahariel local Worker is running ...');
const startRes = runWorker(['start', '--json', ...forwardArgs]);
if (startRes.status !== 0) {
  if (startRes.stdout) console.log(startRes.stdout.trim());
  if (startRes.stderr) console.error(startRes.stderr.trim());
  process.exit(startRes.status || 1);
}

let workerInfo;
try {
  workerInfo = JSON.parse(startRes.stdout);
} catch {
  console.log(startRes.stdout);
  workerInfo = { reused: true, port: 8787 };
}
const startedWorker = workerInfo.reused === false;

console.log(
  `[dev]   API -> http://127.0.0.1:${workerInfo.port}/api/v1/health (${startedWorker ? 'started' : 'reused existing'})`,
);
console.log('[dev]   Web -> http://localhost:5173');

const webProc = IS_WINDOWS
  ? spawn('cmd.exe', ['/d', '/s', '/c', 'pnpm --filter @gahariel/web dev'], {
      stdio: 'inherit',
      env: process.env,
    })
  : spawn('pnpm', ['--filter', '@gahariel/web', 'dev'], {
      stdio: 'inherit',
      env: process.env,
    });

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(
    `\n[dev] Received ${signal}, stopping Vite${startedWorker ? ' and local Worker' : ''}...`,
  );
  if (webProc?.pid) {
    stopTree(webProc.pid);
  }
  if (startedWorker) {
    const stopArgs = ['stop', '--port', String(workerInfo.port)];
    if (workerInfo.persistDir) {
      stopArgs.push('--persist-to', workerInfo.persistDir);
    }
    const stopRes = runWorker(stopArgs);
    if (stopRes.stdout) console.log(stopRes.stdout.trim());
    if (stopRes.stderr) console.error(stopRes.stderr.trim());
  }
  setTimeout(() => process.exit(0), 250);
}

webProc.on('exit', (code) => {
  if (!shuttingDown && code && code !== 0) {
    console.error(`[dev] web exited with code ${code}`);
    shutdown('EXIT');
  }
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
