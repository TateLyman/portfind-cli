#!/usr/bin/env node

'use strict';

const { execSync } = require('child_process');
const net = require('net');
const os = require('os');

// ── ANSI color helpers (no dependencies) ─────────────────────────────────────

const isColorSupported =
  process.stdout.isTTY && !process.env.NO_COLOR;

const c = {
  reset:   isColorSupported ? '\x1b[0m'  : '',
  bold:    isColorSupported ? '\x1b[1m'   : '',
  dim:     isColorSupported ? '\x1b[2m'   : '',
  red:     isColorSupported ? '\x1b[31m'  : '',
  green:   isColorSupported ? '\x1b[32m'  : '',
  yellow:  isColorSupported ? '\x1b[33m'  : '',
  blue:    isColorSupported ? '\x1b[34m'  : '',
  magenta: isColorSupported ? '\x1b[35m'  : '',
  cyan:    isColorSupported ? '\x1b[36m'  : '',
  white:   isColorSupported ? '\x1b[37m'  : '',
  bgRed:   isColorSupported ? '\x1b[41m'  : '',
  bgGreen: isColorSupported ? '\x1b[42m'  : '',
};

const paint = (color, text) => `${c[color]}${text}${c.reset}`;
const bold  = (text) => `${c.bold}${text}${c.reset}`;

// ── Platform detection ───────────────────────────────────────────────────────

const IS_WIN = os.platform() === 'win32';

// ── Helpers ──────────────────────────────────────────────────────────────────

function exec(cmd) {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

function padRight(str, len) {
  str = String(str);
  return str + ' '.repeat(Math.max(0, len - str.length));
}

// ── Core: get process info on a port ─────────────────────────────────────────

function getProcessOnPort(port) {
  if (IS_WIN) {
    const raw = exec(`netstat -ano | findstr :${port} | findstr LISTENING`);
    if (!raw) return null;

    const lines = raw.split('\n');
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      // parts: Proto  Local Address  Foreign Address  State  PID
      if (parts.length >= 5) {
        const localAddr = parts[1];
        // Make sure we match the exact port, not a substring
        const addrPort = localAddr.split(':').pop();
        if (String(addrPort) === String(port)) {
          const pid = parts[parts.length - 1];
          let processName = 'unknown';
          const taskInfo = exec(`tasklist /FI "PID eq ${pid}" /FO CSV /NH`);
          if (taskInfo) {
            const match = taskInfo.match(/"([^"]+)"/);
            if (match) processName = match[1];
          }
          return { port, pid, process: processName, user: '-' };
        }
      }
    }
    return null;
  }

  // macOS / Linux — use lsof
  const raw = exec(`lsof -iTCP:${port} -sTCP:LISTEN -nP 2>/dev/null`);
  if (!raw) return null;

  const lines = raw.split('\n').slice(1); // skip header
  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts.length >= 9) {
      return {
        port,
        pid: parts[1],
        process: parts[0],
        user: parts[2],
      };
    }
  }
  return null;
}

// ── Core: list all listening ports ───────────────────────────────────────────

function getAllListeningPorts() {
  const results = [];

  if (IS_WIN) {
    const raw = exec('netstat -ano | findstr LISTENING');
    if (!raw) return results;

    const seen = new Set();
    for (const line of raw.split('\n')) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 5) {
        const port = parts[1].split(':').pop();
        const pid = parts[parts.length - 1];
        const key = `${port}:${pid}`;
        if (seen.has(key)) continue;
        seen.add(key);
        let processName = 'unknown';
        const taskInfo = exec(`tasklist /FI "PID eq ${pid}" /FO CSV /NH`);
        if (taskInfo) {
          const match = taskInfo.match(/"([^"]+)"/);
          if (match) processName = match[1];
        }
        results.push({ port, pid, process: processName, user: '-' });
      }
    }
  } else {
    const raw = exec('lsof -iTCP -sTCP:LISTEN -nP 2>/dev/null');
    if (!raw) return results;

    const seen = new Set();
    for (const line of raw.split('\n').slice(1)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 9) {
        const nameField = parts[8]; // e.g. *:3000 or 127.0.0.1:8080
        const port = nameField.split(':').pop();
        const pid = parts[1];
        const key = `${port}:${pid}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({ port, pid, process: parts[0], user: parts[2] });
      }
    }
  }

  // Sort by port number
  results.sort((a, b) => Number(a.port) - Number(b.port));
  return results;
}

// ── Core: check if a port is available ───────────────────────────────────────

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

// ── Core: find a free port ───────────────────────────────────────────────────

async function findFreePort(startPort) {
  if (startPort === undefined) {
    // Let the OS pick one
    return new Promise((resolve, reject) => {
      const server = net.createServer();
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        server.close(() => resolve(port));
      });
      server.once('error', reject);
    });
  }

  for (let p = startPort; p <= 65535; p++) {
    if (await isPortAvailable(p)) return p;
  }
  return null;
}

// ── Core: kill process on a port ─────────────────────────────────────────────

function killProcessOnPort(port) {
  const info = getProcessOnPort(port);
  if (!info) {
    console.log(paint('green', `  Port ${port} is not in use.`));
    return;
  }

  console.log(
    paint('yellow', `  Killing process ${bold(info.process)} (PID ${info.pid}) on port ${port}...`)
  );

  try {
    if (IS_WIN) {
      execSync(`taskkill /PID ${info.pid} /F`, { stdio: 'pipe' });
    } else {
      execSync(`kill -9 ${info.pid}`, { stdio: 'pipe' });
    }
    console.log(paint('green', `  Process ${info.pid} killed.`));
  } catch {
    console.error(paint('red', `  Failed to kill process ${info.pid}. Try running with sudo.`));
    process.exit(1);
  }
}

// ── Core: scan port range ────────────────────────────────────────────────────

async function scanRange(start, end) {
  console.log(
    paint('cyan', `\n  Scanning ports ${bold(String(start))}${c.cyan}-${bold(String(end))}...\n`)
  );

  const colPort    = 7;
  const colStatus  = 9;
  const colPid     = 8;
  const colProcess = 16;

  console.log(
    `  ${paint('dim', padRight('PORT', colPort))}${paint('dim', padRight('STATUS', colStatus))}${paint('dim', padRight('PID', colPid))}${paint('dim', 'PROCESS')}`
  );

  let freeCount = 0;
  let usedCount = 0;

  for (let p = start; p <= end; p++) {
    const info = getProcessOnPort(p);
    if (info) {
      usedCount++;
      console.log(
        `  ${paint('white', padRight(String(p), colPort))}${paint('red', padRight('IN USE', colStatus))}${paint('yellow', padRight(info.pid, colPid))}${paint('white', info.process)}`
      );
    } else {
      freeCount++;
      console.log(
        `  ${paint('white', padRight(String(p), colPort))}${paint('green', padRight('FREE', colStatus))}${paint('dim', padRight('-', colPid))}${paint('dim', '-')}`
      );
    }
  }

  console.log(
    `\n  ${paint('green', `${freeCount} free`)}, ${paint('red', `${usedCount} in use`)}\n`
  );
}

// ── CLI: print usage ─────────────────────────────────────────────────────────

function printUsage() {
  console.log(`
  ${bold(paint('cyan', 'portfind'))} ${paint('dim', '- Find what\'s using a port, kill it, or find an open port')}

  ${bold('Usage:')}

    ${paint('cyan', 'portfind <port>')}            Show what process is using a port
    ${paint('cyan', 'portfind <port> --kill')}     Kill the process on that port
    ${paint('cyan', 'portfind --free')}             Find a random available port
    ${paint('cyan', 'portfind --free <port>')}      Find next available port starting from <port>
    ${paint('cyan', 'portfind --scan <from-to>')}   Scan a range of ports
    ${paint('cyan', 'portfind --list')}             List all listening ports and processes

  ${bold('Examples:')}

    ${paint('dim', '$')} portfind 3000
    ${paint('dim', '$')} portfind 8080 --kill
    ${paint('dim', '$')} portfind --free
    ${paint('dim', '$')} portfind --free 3000
    ${paint('dim', '$')} portfind --scan 3000-3010
    ${paint('dim', '$')} portfind --list
`);
}

// ── CLI: main entry ──────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printUsage();
    return;
  }

  // ── --list ───────────────────────────────────────────────────────────────
  if (args.includes('--list')) {
    const ports = getAllListeningPorts();
    if (ports.length === 0) {
      console.log(paint('yellow', '\n  No listening ports found.\n'));
      return;
    }

    const colPort    = 7;
    const colPid     = 8;
    const colProcess = 18;

    console.log(
      `\n  ${paint('dim', padRight('PORT', colPort))}${paint('dim', padRight('PID', colPid))}${paint('dim', padRight('PROCESS', colProcess))}${paint('dim', 'USER')}`
    );

    for (const p of ports) {
      console.log(
        `  ${paint('cyan', padRight(String(p.port), colPort))}${paint('yellow', padRight(p.pid, colPid))}${paint('white', padRight(p.process, colProcess))}${paint('dim', p.user)}`
      );
    }
    console.log(`\n  ${paint('dim', `${ports.length} listening port(s)`)}\n`);
    return;
  }

  // ── --free ───────────────────────────────────────────────────────────────
  if (args.includes('--free')) {
    const freeIdx = args.indexOf('--free');
    const nextArg = args[freeIdx + 1];
    let startPort;

    if (nextArg && /^\d+$/.test(nextArg)) {
      startPort = parseInt(nextArg, 10);
    }

    const port = await findFreePort(startPort);
    if (port === null) {
      console.error(paint('red', '\n  No free port found.\n'));
      process.exit(1);
    }

    if (startPort !== undefined && port === startPort) {
      console.log(paint('green', `\n  Port ${bold(String(port))} is available.\n`));
    } else if (startPort !== undefined) {
      console.log(
        paint('yellow', `\n  Port ${startPort} is in use. `) +
        paint('green', `Next available: ${bold(String(port))}\n`)
      );
    } else {
      console.log(paint('green', `\n  Available port: ${bold(String(port))}\n`));
    }
    return;
  }

  // ── --scan ───────────────────────────────────────────────────────────────
  if (args.includes('--scan')) {
    const scanIdx = args.indexOf('--scan');
    const rangeArg = args[scanIdx + 1];

    if (!rangeArg || !/^\d+-\d+$/.test(rangeArg)) {
      console.error(paint('red', '\n  Usage: portfind --scan <start>-<end>  (e.g. --scan 3000-3010)\n'));
      process.exit(1);
    }

    const [start, end] = rangeArg.split('-').map(Number);
    if (start > end || start < 1 || end > 65535) {
      console.error(paint('red', '\n  Invalid port range. Ports must be 1-65535 and start <= end.\n'));
      process.exit(1);
    }

    await scanRange(start, end);
    return;
  }

  // ── <port> [--kill] ──────────────────────────────────────────────────────
  const portArg = args.find((a) => /^\d+$/.test(a));
  if (!portArg) {
    printUsage();
    return;
  }

  const port = parseInt(portArg, 10);
  if (port < 1 || port > 65535) {
    console.error(paint('red', '\n  Port must be between 1 and 65535.\n'));
    process.exit(1);
  }

  if (args.includes('--kill')) {
    killProcessOnPort(port);
    return;
  }

  // Default: show info about the port
  const info = getProcessOnPort(port);
  if (!info) {
    console.log(paint('green', `\n  Port ${bold(String(port))} is free — nothing is using it.\n`));
    return;
  }

  const colPort    = 7;
  const colPid     = 8;
  const colProcess = 18;

  console.log(
    `\n  ${paint('dim', padRight('PORT', colPort))}${paint('dim', padRight('PID', colPid))}${paint('dim', padRight('PROCESS', colProcess))}${paint('dim', 'USER')}`
  );
  console.log(
    `  ${paint('cyan', padRight(String(info.port), colPort))}${paint('yellow', padRight(info.pid, colPid))}${paint('white', padRight(info.process, colProcess))}${paint('dim', info.user)}`
  );
  console.log();
}

main().catch((err) => {
  console.error(paint('red', `\n  Error: ${err.message}\n`));
  process.exit(1);
});
