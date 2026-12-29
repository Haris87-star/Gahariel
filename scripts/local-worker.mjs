/* global AbortController, clearTimeout, fetch */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const API_DIR = path.join(REPO_ROOT, 'apps', 'api');
const WRANGLER_TOML_PATH = path.join(API_DIR, 'wrangler.toml');
const DEFAULT_QA_HOME = path.join(os.homedir(), '.gahariel-local-qa');
const EXPECTED_DB_NAME = 'nirmaan-nexus-local';
const EXPECTED_LOCAL_DB_ID = '00000000-0000-0000-0000-000000000001';
const COMMAND_SIGNATURE = 'gahariel-local-worker';
const IS_WINDOWS = process.platform === 'win32';

/**
 * Resolve wrangler's JS entry point directly so Node can spawn it without a
 * cmd.exe wrapper (preventing orphaned workerd.exe processes on Windows).
 */
function resolveWranglerBin() {
  const candidates = [
    path.join(API_DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    path.join(REPO_ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function parseArgs(argv) {
  const command = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'start';
  const rest = argv[0] && !argv[0].startsWith('-') ? argv.slice(1) : argv;
  const opts = {
    command,
    host: process.env.GAHARIEL_LOCAL_HOST || '127.0.0.1',
    port: Number.parseInt(process.env.GAHARIEL_LOCAL_PORT || '8787', 10),
    persistDir: process.env.GAHARIEL_LOCAL_D1_DIR || path.join(DEFAULT_QA_HOME, 'd1-state'),
    foreground: false,
    noMigrate: false,
    json: false,
  };

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--lan') {
      opts.host = '0.0.0.0';
    } else if (arg === '--host' && rest[i + 1]) {
      opts.host = rest[++i];
    } else if (arg === '--port' && rest[i + 1]) {
      opts.port = Number.parseInt(rest[++i], 10);
    } else if (arg === '--persist-to' && rest[i + 1]) {
      opts.persistDir = path.resolve(rest[++i]);
    } else if (arg === '--foreground') {
      opts.foreground = true;
    } else if (arg === '--no-migrate') {
      opts.noMigrate = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.command = 'help';
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!Number.isInteger(opts.port) || opts.port < 1024 || opts.port > 65535) {
    throw new Error(`Invalid port: ${opts.port}. Choose an integer between 1024 and 65535.`);
  }
  opts.persistDir = path.resolve(opts.persistDir);
  return opts;
}

function getStatePaths(persistDir) {
  const stateRoot = path.dirname(persistDir);
  return {
    stateRoot,
    stateFile: path.join(stateRoot, 'worker-state.json'),
    logDir: path.join(stateRoot, 'logs'),
    logFile: path.join(stateRoot, 'logs', 'worker.log'),
  };
}

function readState(stateFile) {
  if (!fs.existsSync(stateFile)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.signature === COMMAND_SIGNATURE) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function writeState(stateFile, data) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function clearState(stateFile) {
  try {
    if (fs.existsSync(stateFile)) {
      fs.unlinkSync(stateFile);
    }
  } catch {
    // Best-effort cleanup of stale state file.
  }
}

function buildCleanEnv() {
  const env = { ...process.env };
  delete env.HTTP_PROXY;
  delete env.HTTPS_PROXY;
  delete env.http_proxy;
  delete env.https_proxy;
  return env;
}

/**
 * Safety guard: verify wrangler.toml's default (non-env.*) block is strictly
 * configured for local development and the placeholder local D1 database ID.
 */
function assertLocalWranglerSafety() {
  const majorNode = Number.parseInt(process.versions.node.split('.')[0] || '0', 10);
  if (majorNode < 24) {
    throw new Error(`Node >= 24 is required (detected ${process.versions.node}).`);
  }
  if (!fs.existsSync(WRANGLER_TOML_PATH)) {
    throw new Error(`Missing Wrangler config at ${WRANGLER_TOML_PATH}`);
  }
  const raw = fs.readFileSync(WRANGLER_TOML_PATH, 'utf8');
  // Inspect only default config before the first [env.*] section.
  const defaultSection = raw.split(/^\s*\[env\./m)[0] || '';
  if (!/APP_ENV\s*=\s*"development"/.test(defaultSection)) {
    throw new Error(
      'Safety stop: default [vars] in wrangler.toml must set APP_ENV = "development".',
    );
  }
  if (!new RegExp(`database_name\\s*=\\s*"${EXPECTED_DB_NAME}"`).test(defaultSection)) {
    throw new Error(`Safety stop: default D1 database_name must be "${EXPECTED_DB_NAME}".`);
  }
  if (!new RegExp(`database_id\\s*=\\s*"${EXPECTED_LOCAL_DB_ID}"`).test(defaultSection)) {
    throw new Error(
      `Safety stop: default D1 database_id must be local placeholder "${EXPECTED_LOCAL_DB_ID}".`,
    );
  }
}

function getLanIpv4Addresses() {
  const out = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        out.push(info.address);
      }
    }
  }
  return out;
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function getProcessInfo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (IS_WINDOWS) {
    const ps = [
      `$p = Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}" -ErrorAction SilentlyContinue`,
      'if ($p) { [PSCustomObject]@{ pid = $p.ProcessId; parentPid = $p.ParentProcessId; name = $p.Name; commandLine = $p.CommandLine } | ConvertTo-Json -Compress }',
    ].join('; ');
    const res = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], {
      encoding: 'utf8',
      windowsHide: true,
    });
    if (res.status !== 0 || !res.stdout.trim()) return null;
    try {
      return JSON.parse(res.stdout.trim());
    } catch {
      return null;
    }
  }

  const res = spawnSync('ps', ['-o', 'pid=,ppid=,comm=,args=', '-p', String(pid)], {
    encoding: 'utf8',
  });
  if (res.status !== 0 || !res.stdout.trim()) return null;
  const line = res.stdout.trim();
  const match = line.match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
  if (!match) return null;
  return {
    pid: Number.parseInt(match[1], 10),
    parentPid: Number.parseInt(match[2], 10),
    name: match[3],
    commandLine: match[4],
  };
}

function getListeningPid(port) {
  if (IS_WINDOWS) {
    const ps = [
      `$c = Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1`,
      'if ($c) { [PSCustomObject]@{ pid = $c.OwningProcess; address = $c.LocalAddress; port = $c.LocalPort } | ConvertTo-Json -Compress }',
    ].join('; ');
    const res = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], {
      encoding: 'utf8',
      windowsHide: true,
    });
    if (res.status !== 0 || !res.stdout.trim()) return null;
    try {
      return JSON.parse(res.stdout.trim());
    } catch {
      return null;
    }
  }

  const res = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], {
    encoding: 'utf8',
  });
  if (res.status === 0 && res.stdout.trim()) {
    const first = Number.parseInt(res.stdout.trim().split(/\s+/)[0], 10);
    if (Number.isInteger(first) && first > 0) {
      return { pid: first, address: '127.0.0.1', port };
    }
  }
  return null;
}

function isPortOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    const done = (value) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(500);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function looksLikeGaharielWorkerCommand(cmd) {
  if (!cmd) return false;
  const lower = cmd.toLowerCase();
  const repoLower = REPO_ROOT.toLowerCase();
  const hasRepo = lower.includes(repoLower) || lower.includes('gahariel');
  const isWranglerOrWorkerd = lower.includes('wrangler') || lower.includes('workerd');
  return hasRepo && isWranglerOrWorkerd;
}

/**
 * Walk parent processes on Windows/POSIX to locate the controlling wrangler
 * node process (if started externally without worker-state.json).
 */
function findWranglerAncestor(startPid) {
  let currentPid = startPid;
  let candidate = null;
  for (let depth = 0; depth < 6; depth += 1) {
    const info = getProcessInfo(currentPid);
    if (!info) break;
    const name = (info.name || '').toLowerCase();
    const cmd = (info.commandLine || '').toLowerCase();
    if (
      (name === 'node.exe' || name === 'node') &&
      cmd.includes('wrangler') &&
      cmd.includes('dev') &&
      cmd.includes('gahariel')
    ) {
      candidate = info;
    }
    if (!info.parentPid || info.parentPid === currentPid || info.parentPid <= 4) break;
    currentPid = info.parentPid;
  }
  return candidate;
}

function extractPersistDirFromCmd(cmd) {
  if (!cmd) return null;
  const m = cmd.match(/--persist-to(?:\s+|=)(?:"([^"]+)"|'([^']+)'|(\S+))/i);
  const raw = m ? m[1] || m[2] || m[3] : null;
  return raw ? path.resolve(raw) : null;
}

async function fetchJson(url, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return { status: res.status, ok: res.ok, body };
  } catch (err) {
    return {
      status: 0,
      ok: false,
      body: null,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeApi(port) {
  const base = `http://127.0.0.1:${port}`;
  const [health, version, storage] = await Promise.all([
    fetchJson(`${base}/api/v1/health`),
    fetchJson(`${base}/api/v1/version`),
    fetchJson(`${base}/api/v1/storage/status`),
  ]);

  const isGaharielDev =
    health.ok &&
    health.body?.ok === true &&
    health.body?.data?.service === 'gahariel-api' &&
    health.body?.data?.environment === 'development';

  return {
    base,
    health,
    version,
    storage,
    isGaharielDev,
    dbConnected:
      health.body?.data?.database?.configured === true &&
      health.body?.data?.database?.status === 'connected',
    ready:
      isGaharielDev &&
      health.body?.data?.database?.status === 'connected' &&
      version.ok &&
      version.body?.ok === true &&
      storage.ok &&
      storage.body?.ok === true,
  };
}

async function waitForReady(port, timeoutMs = 35000) {
  const deadline = Date.now() + timeoutMs;
  let lastProbe = null;
  while (Date.now() < deadline) {
    lastProbe = await probeApi(port);
    if (lastProbe.ready) {
      return lastProbe;
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return lastProbe;
}

function runWranglerSync(wranglerBin, args) {
  return spawnSync(process.execPath, [wranglerBin, ...args], {
    cwd: API_DIR,
    env: buildCleanEnv(),
    encoding: 'utf8',
    windowsHide: true,
  });
}

function checkAndApplyLocalMigrations(wranglerBin, persistDir, noMigrate) {
  fs.mkdirSync(persistDir, { recursive: true });
  const listRes = runWranglerSync(wranglerBin, [
    'd1',
    'migrations',
    'list',
    EXPECTED_DB_NAME,
    '--local',
    '--persist-to',
    persistDir,
  ]);

  if (listRes.status !== 0) {
    throw new Error(`Failed to inspect local D1 migrations:\n${listRes.stderr || listRes.stdout}`);
  }

  const output = `${listRes.stdout}\n${listRes.stderr}`;
  if (output.includes('No migrations to apply')) {
    return { status: 'up_to_date', applied: false };
  }

  if (noMigrate) {
    console.log('[worker] Pending local migrations detected (skipped due to --no-migrate).');
    return { status: 'pending_skipped', applied: false };
  }

  console.log(`[worker] Applying pending local migrations to ${persistDir} ...`);
  const applyRes = runWranglerSync(wranglerBin, [
    'd1',
    'migrations',
    'apply',
    EXPECTED_DB_NAME,
    '--local',
    '--persist-to',
    persistDir,
    '--force',
  ]);
  if (applyRes.status !== 0) {
    throw new Error(`Failed to apply local D1 migrations:\n${applyRes.stderr || applyRes.stdout}`);
  }
  return { status: 'applied', applied: true };
}

function terminateVerifiedTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (IS_WINDOWS) {
    const res = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    return res.status === 0;
  }
  try {
    process.kill(-pid, 'SIGTERM');
    return true;
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
      return true;
    } catch {
      return false;
    }
  }
}

async function waitForPortClosed(port, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const open = await isPortOpen(port);
    if (!open) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return !(await isPortOpen(port));
}

function printRunningSummary(info) {
  if (info.json) {
    console.log(JSON.stringify(info, null, 2));
    return;
  }
  console.log('[worker] Gahariel local Worker is READY');
  console.log(`  Status:        ${info.reused ? 'REUSED_EXISTING' : 'STARTED'}`);
  console.log(`  URL (local):   http://127.0.0.1:${info.port}`);
  if (info.host === '0.0.0.0' && info.lanUrls.length > 0) {
    for (const url of info.lanUrls) {
      console.log(`  URL (LAN):     ${url}`);
    }
  }
  console.log(`  Bind Address:  ${info.host}:${info.port}`);
  console.log(`  Worker PID:    ${info.pid ?? 'unknown'}`);
  console.log(`  Listener PID:  ${info.listenerPid ?? 'unknown'}`);
  console.log(`  Local D1 Dir:  ${info.persistDir}`);
  console.log(`  Migrations:    ${info.migrations}`);
  console.log(`  Health:        ${info.healthStatus} (db=${info.dbStatus})`);
  console.log(`  Version:       ${info.version}`);
  console.log(`  Storage Mode:  ${info.storageMode}`);
  console.log(
    `  .dev.vars:     ${info.devVarsPresent ? 'present (ignored file)' : 'absent (uses wrangler.toml safe defaults)'}`,
  );
  if (info.logFile) {
    console.log(`  Log File:      ${info.logFile}`);
  }
  console.log(`  Stop Command:  pnpm api:stop`);
}

async function inspectExisting(port, stateFile) {
  const saved = readState(stateFile);
  if (saved && !isPidAlive(saved.pid)) {
    const listener = getListeningPid(port);
    if (!listener || listener.pid !== saved.listenerPid) {
      console.log(`[worker] Cleaning stale state file from previous exited PID ${saved.pid}.`);
      clearState(stateFile);
    }
  }

  const listener = getListeningPid(port);
  const portBusy = Boolean(listener) || (await isPortOpen(port));
  if (!portBusy) {
    return {
      occupied: false,
      isGahariel: false,
      saved: readState(stateFile),
      listener: null,
      proc: null,
      probe: null,
    };
  }

  const proc = listener ? getProcessInfo(listener.pid) : null;
  const probe = await probeApi(port);
  const currentSaved = readState(stateFile);
  const matchesSaved =
    Boolean(currentSaved) &&
    listener &&
    (listener.pid === currentSaved.listenerPid || listener.pid === currentSaved.pid);
  const matchesCmd = looksLikeGaharielWorkerCommand(proc?.commandLine || '');
  const ancestor = listener ? findWranglerAncestor(listener.pid) : null;
  const isGahariel = probe.isGaharielDev && (matchesSaved || matchesCmd || Boolean(ancestor));

  return {
    occupied: true,
    isGahariel,
    saved: currentSaved,
    listener,
    proc,
    ancestor,
    probe,
  };
}

async function cmdStatus(opts) {
  const { stateFile, logFile } = getStatePaths(opts.persistDir);
  const existing = await inspectExisting(opts.port, stateFile);
  if (!existing.occupied) {
    const payload = {
      running: false,
      port: opts.port,
      persistDir: opts.persistDir,
      devVarsPresent: fs.existsSync(path.join(API_DIR, '.dev.vars')),
    };
    if (opts.json) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log(`[worker] NOT RUNNING on port ${opts.port}`);
      console.log(`  Local D1 Dir:  ${opts.persistDir}`);
      console.log(`  .dev.vars:     ${payload.devVarsPresent ? 'present' : 'absent'}`);
    }
    return;
  }

  if (!existing.isGahariel) {
    console.error(
      `[worker] Port ${opts.port} is occupied by an UNRELATED process (refusing to manage it).`,
    );
    if (existing.proc) {
      console.error(`  PID: ${existing.proc.pid} (${existing.proc.name})`);
      console.error(`  CMD: ${existing.proc.commandLine}`);
    }
    process.exitCode = 1;
    return;
  }

  const host = existing.listener?.address || existing.saved?.host || '127.0.0.1';
  const persistFromCmd = extractPersistDirFromCmd(existing.ancestor?.commandLine || '');
  const persistDir = existing.saved?.persistDir || persistFromCmd || opts.persistDir;
  const lanUrls =
    host === '0.0.0.0' ? getLanIpv4Addresses().map((ip) => `http://${ip}:${opts.port}`) : [];
  printRunningSummary({
    running: true,
    reused: true,
    json: opts.json,
    host,
    port: opts.port,
    lanUrls,
    pid: existing.saved?.pid || existing.ancestor?.pid || existing.listener?.pid || null,
    listenerPid: existing.listener?.pid || null,
    persistDir,
    migrations: 'not_rechecked_on_status',
    healthStatus: existing.probe?.health.body?.data?.status || 'unknown',
    dbStatus: existing.probe?.health.body?.data?.database?.status || 'unknown',
    version: existing.probe?.version.body?.data?.version || 'unknown',
    storageMode: existing.probe?.storage.body?.data?.mode || 'unknown',
    devVarsPresent: fs.existsSync(path.join(API_DIR, '.dev.vars')),
    logFile: fs.existsSync(logFile) ? logFile : null,
  });
}

async function cmdStop(opts) {
  const { stateFile } = getStatePaths(opts.persistDir);
  const existing = await inspectExisting(opts.port, stateFile);

  if (!existing.occupied) {
    if (existing.saved && isPidAlive(existing.saved.pid)) {
      const proc = getProcessInfo(existing.saved.pid);
      if (looksLikeGaharielWorkerCommand(proc?.commandLine || '')) {
        terminateVerifiedTree(existing.saved.pid);
      }
    }
    clearState(stateFile);
    console.log(`[worker] Already stopped (port ${opts.port} is free).`);
    return true;
  }

  if (!existing.isGahariel) {
    console.error(
      `[worker] REFUSING to stop port ${opts.port}: owning process is not verified as Gahariel local Worker.`,
    );
    if (existing.proc) {
      console.error(`  PID: ${existing.proc.pid} (${existing.proc.name})`);
      console.error(`  CMD: ${existing.proc.commandLine}`);
    }
    process.exitCode = 1;
    return false;
  }

  const targetPid = existing.saved?.pid || existing.ancestor?.pid || existing.listener?.pid;
  console.log(
    `[worker] Stopping Gahariel local Worker (PID ${targetPid}, listener ${existing.listener?.pid}) ...`,
  );
  terminateVerifiedTree(targetPid);
  if (
    existing.listener &&
    existing.listener.pid !== targetPid &&
    isPidAlive(existing.listener.pid)
  ) {
    const lp = getProcessInfo(existing.listener.pid);
    if (looksLikeGaharielWorkerCommand(lp?.commandLine || '')) {
      terminateVerifiedTree(existing.listener.pid);
    }
  }

  const closed = await waitForPortClosed(opts.port, 8000);
  if (!closed) {
    throw new Error(`Port ${opts.port} remained open after stopping PID ${targetPid}.`);
  }
  clearState(stateFile);
  console.log(`[worker] Stopped cleanly. Port ${opts.port} is now free.`);
  return true;
}

async function cmdStart(opts) {
  assertLocalWranglerSafety();
  const wranglerBin = resolveWranglerBin();
  if (!wranglerBin) {
    throw new Error('Could not locate wrangler/bin/wrangler.js. Run `pnpm install` first.');
  }

  const { stateFile, logDir, logFile } = getStatePaths(opts.persistDir);
  const existing = await inspectExisting(opts.port, stateFile);

  if (existing.occupied) {
    if (!existing.isGahariel) {
      console.error(`[worker] Port ${opts.port} is already occupied by an UNRELATED process.`);
      if (existing.proc) {
        console.error(`  PID: ${existing.proc.pid} (${existing.proc.name})`);
        console.error(`  CMD: ${existing.proc.commandLine}`);
      }
      console.error('Stop that process manually or pass --port <other-port>. Refusing to kill it.');
      process.exitCode = 1;
      return { reused: false, started: false };
    }

    const runningHost = existing.listener?.address || existing.saved?.host || '127.0.0.1';
    const runningPersist =
      existing.saved?.persistDir ||
      extractPersistDirFromCmd(existing.ancestor?.commandLine || '') ||
      null;

    if (opts.host === '0.0.0.0' && runningHost !== '0.0.0.0') {
      console.error(
        `[worker] Existing Gahariel Worker is bound to ${runningHost}:${opts.port}, not 0.0.0.0:${opts.port}. Run \`pnpm api:restart -- --lan\` to switch cleanly.`,
      );
      process.exitCode = 1;
      return { reused: false, started: false };
    }
    if (
      runningPersist &&
      path.resolve(runningPersist).toLowerCase() !== opts.persistDir.toLowerCase()
    ) {
      console.error(
        `[worker] Existing Gahariel Worker uses D1 dir ${runningPersist} (requested ${opts.persistDir}). Run \`pnpm api:stop\` first.`,
      );
      process.exitCode = 1;
      return { reused: false, started: false };
    }

    const lanUrls =
      runningHost === '0.0.0.0'
        ? getLanIpv4Addresses().map((ip) => `http://${ip}:${opts.port}`)
        : [];
    printRunningSummary({
      running: true,
      reused: true,
      json: opts.json,
      host: runningHost,
      port: opts.port,
      lanUrls,
      pid: existing.saved?.pid || existing.ancestor?.pid || existing.listener?.pid || null,
      listenerPid: existing.listener?.pid || null,
      persistDir: runningPersist || opts.persistDir,
      migrations: 'existing_instance_kept',
      healthStatus: existing.probe?.health.body?.data?.status || 'unknown',
      dbStatus: existing.probe?.health.body?.data?.database?.status || 'unknown',
      version: existing.probe?.version.body?.data?.version || 'unknown',
      storageMode: existing.probe?.storage.body?.data?.mode || 'unknown',
      devVarsPresent: fs.existsSync(path.join(API_DIR, '.dev.vars')),
      logFile: fs.existsSync(logFile) ? logFile : null,
    });
    return { reused: true, started: false };
  }

  const migrationResult = checkAndApplyLocalMigrations(
    wranglerBin,
    opts.persistDir,
    opts.noMigrate,
  );
  const wranglerArgs = [
    wranglerBin,
    'dev',
    '--local',
    '--ip',
    opts.host,
    '--port',
    String(opts.port),
    '--persist-to',
    opts.persistDir,
  ];

  fs.mkdirSync(logDir, { recursive: true });
  const env = buildCleanEnv();

  if (opts.foreground) {
    const child = spawn(process.execPath, wranglerArgs, {
      cwd: API_DIR,
      env,
      stdio: 'inherit',
    });

    let stopping = false;
    const shutdown = () => {
      if (stopping) return;
      stopping = true;
      terminateVerifiedTree(child.pid);
      clearState(stateFile);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);

    const probe = await waitForReady(opts.port, 35000);
    if (probe?.ready) {
      const listener = getListeningPid(opts.port);
      writeState(stateFile, {
        signature: COMMAND_SIGNATURE,
        pid: child.pid,
        listenerPid: listener?.pid || null,
        host: opts.host,
        port: opts.port,
        persistDir: opts.persistDir,
        startedAt: new Date().toISOString(),
      });
      const lanUrls =
        opts.host === '0.0.0.0'
          ? getLanIpv4Addresses().map((ip) => `http://${ip}:${opts.port}`)
          : [];
      printRunningSummary({
        running: true,
        reused: false,
        json: opts.json,
        host: opts.host,
        port: opts.port,
        lanUrls,
        pid: child.pid,
        listenerPid: listener?.pid || null,
        persistDir: opts.persistDir,
        migrations: migrationResult.status,
        healthStatus: probe.health.body?.data?.status || 'unknown',
        dbStatus: probe.health.body?.data?.database?.status || 'unknown',
        version: probe.version.body?.data?.version || 'unknown',
        storageMode: probe.storage.body?.data?.mode || 'unknown',
        devVarsPresent: fs.existsSync(path.join(API_DIR, '.dev.vars')),
        logFile: null,
      });
    } else {
      terminateVerifiedTree(child.pid);
      throw new Error(`Local Worker failed readiness check on port ${opts.port}.`);
    }

    await new Promise((resolve) => {
      child.once('exit', (code) => {
        clearState(stateFile);
        if (code && code !== 0 && !stopping) {
          process.exitCode = code;
        }
        resolve();
      });
    });
    return { reused: false, started: true };
  }

  const logFd = fs.openSync(logFile, 'a');
  fs.writeSync(
    logFd,
    `\n--- [${new Date().toISOString()}] Starting Gahariel local Worker (${opts.host}:${opts.port}, persist=${opts.persistDir}) ---\n`,
  );
  const child = spawn(process.execPath, wranglerArgs, {
    cwd: API_DIR,
    env,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd],
  });
  fs.closeSync(logFd);
  child.unref();

  const probe = await waitForReady(opts.port, 35000);
  if (!probe?.ready) {
    terminateVerifiedTree(child.pid);
    clearState(stateFile);
    const tail = fs.existsSync(logFile)
      ? fs.readFileSync(logFile, 'utf8').split(/\r?\n/).slice(-25).join('\n')
      : '';
    throw new Error(
      `Local Worker failed readiness check on port ${opts.port}.\nRecent log:\n${tail}`,
    );
  }

  const listener = getListeningPid(opts.port);
  writeState(stateFile, {
    signature: COMMAND_SIGNATURE,
    pid: child.pid,
    listenerPid: listener?.pid || null,
    host: opts.host,
    port: opts.port,
    persistDir: opts.persistDir,
    startedAt: new Date().toISOString(),
  });

  const lanUrls =
    opts.host === '0.0.0.0' ? getLanIpv4Addresses().map((ip) => `http://${ip}:${opts.port}`) : [];
  printRunningSummary({
    running: true,
    reused: false,
    json: opts.json,
    host: opts.host,
    port: opts.port,
    lanUrls,
    pid: child.pid,
    listenerPid: listener?.pid || null,
    persistDir: opts.persistDir,
    migrations: migrationResult.status,
    healthStatus: probe.health.body?.data?.status || 'unknown',
    dbStatus: probe.health.body?.data?.database?.status || 'unknown',
    version: probe.version.body?.data?.version || 'unknown',
    storageMode: probe.storage.body?.data?.mode || 'unknown',
    devVarsPresent: fs.existsSync(path.join(API_DIR, '.dev.vars')),
    logFile,
  });
  return { reused: false, started: true };
}

function printHelp() {
  console.log(`Gahariel Local Worker Launcher

Usage:
  node ./scripts/local-worker.mjs <start|stop|restart|status> [options]

Options:
  --lan                Bind to 0.0.0.0 for physical Android LAN QA
  --host <ip>          Bind host (default: 127.0.0.1)
  --port <port>        Listen port (default: 8787)
  --persist-to <dir>   Local D1 directory (default: ~/.gahariel-local-qa/d1-state)
  --foreground         Run attached in the current terminal
  --no-migrate         Skip automatic local migration apply
  --json               Emit structured JSON output
`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.command === 'help') {
    printHelp();
    return;
  }
  if (opts.command === 'status') {
    await cmdStatus(opts);
    return;
  }
  if (opts.command === 'stop') {
    await cmdStop(opts);
    return;
  }
  if (opts.command === 'restart') {
    const ok = await cmdStop(opts);
    if (ok) {
      await cmdStart(opts);
    }
    return;
  }
  if (opts.command === 'start') {
    await cmdStart(opts);
    return;
  }
  throw new Error(`Unknown command: ${opts.command}`);
}

main().catch((err) => {
  console.error(`[worker] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
