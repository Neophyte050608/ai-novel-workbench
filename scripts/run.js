// Cross-platform dispatcher for the repo shell scripts.
//   node scripts/run.js dev   -> dev.ps1  (Windows) / dev.sh  (macOS & Linux)
//   node scripts/run.js stop  -> stop.ps1 (Windows) / stop.sh (macOS & Linux)
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const scriptsDir = __dirname;
const rootDir = path.resolve(scriptsDir, '..');
const isWindows = process.platform === 'win32';

const commands = {
  dev: { win: 'dev.ps1', posix: 'dev.sh' },
  stop: { win: 'stop.ps1', posix: 'stop.sh' },
};

const name = process.argv[2];
const entry = commands[name];
if (!entry) {
  console.error(`[ai-novel] Unknown command "${name ?? ''}". Use: ${Object.keys(commands).join(', ')}`);
  process.exit(1);
}

const scriptPath = path.join(scriptsDir, isWindows ? entry.win : entry.posix);
if (!fs.existsSync(scriptPath)) {
  console.error(`[ai-novel] Missing script: ${scriptPath}`);
  process.exit(1);
}

function findPowerShell() {
  for (const candidate of ['pwsh', 'powershell']) {
    const probe = spawnSync(candidate, ['-NoProfile', '-Command', 'exit 0'], { stdio: 'ignore' });
    if (!probe.error && probe.status === 0) return candidate;
  }
  return 'powershell';
}

const command = isWindows ? findPowerShell() : 'bash';
const args = isWindows
  ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath]
  : [scriptPath];

const result = spawnSync(command, args, { stdio: 'inherit', cwd: rootDir, env: process.env });
if (result.error) {
  console.error(`[ai-novel] Failed to launch ${command}: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status === null ? 1 : result.status);
