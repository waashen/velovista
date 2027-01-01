import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const DEFAULT_PORTS = [5173, 4173, 8787];
const ALLOWED_DEV_PROCESS = /\b(node|vite|wrangler|workerd|esbuild)\b/i;

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function getListeningPids(port) {
  try {
    const out = execFileSync(
      'lsof',
      ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();
    if (!out) return [];
    return [...new Set(
      out
        .split(/\s+/)
        .map((s) => Number.parseInt(s, 10))
        .filter((pid) => Number.isInteger(pid) && pid > 0 && pid !== process.pid && pid !== process.ppid),
    )];
  } catch (err) {
    // lsof exits with status 1 and empty stderr when nothing is listening on the port.
    if (err?.status === 1 && !String(err?.stderr ?? '').trim()) {
      return [];
    }
    throw err;
  }
}

function getProcessCommand(pid) {
  try {
    return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return '';
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function stopPid(pid, port, command) {
  try {
    process.kill(pid, 'SIGTERM');
  } catch (err) {
    if (err?.code === 'ESRCH') return { stopped: true };
    if (err?.code === 'EPERM') {
      return {
        stopped: false,
        error: `Port ${port} is held by PID ${pid} (${command || 'unknown'}), but permission was denied when stopping it. Run \`npm run stop:dev\` with host permissions.`,
      };
    }
    throw err;
  }

  for (let i = 0; i < 20; i += 1) {
    if (!isAlive(pid)) return { stopped: true };
    sleepSync(100);
  }

  try {
    process.kill(pid, 'SIGKILL');
  } catch (err) {
    if (err?.code !== 'ESRCH') {
      return {
        stopped: false,
        error: `Failed to force-stop PID ${pid} on port ${port}: ${err.message}`,
      };
    }
  }

  for (let i = 0; i < 10; i += 1) {
    if (!isAlive(pid)) return { stopped: true };
    sleepSync(100);
  }

  return {
    stopped: false,
    error: `PID ${pid} on port ${port} did not exit after SIGKILL.`,
  };
}

export function parsePorts(argv) {
  if (!argv || argv.length === 0) return DEFAULT_PORTS;
  const ports = argv
    .map((arg) => Number.parseInt(arg, 10))
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 65535);
  return ports.length > 0 ? ports : DEFAULT_PORTS;
}

function runCli() {
  const ports = parsePorts(process.argv.slice(2));
  const errors = [];
  let stoppedCount = 0;

  for (const port of ports) {
    let pids;
    try {
      pids = getListeningPids(port);
    } catch (err) {
      errors.push(`Could not inspect port ${port}: ${err.message}`);
      continue;
    }

    for (const pid of pids) {
      const command = getProcessCommand(pid);
      if (command && !ALLOWED_DEV_PROCESS.test(command)) {
        errors.push(
          `Port ${port} is in use by a non-dev process (PID ${pid}: ${command}). Refusing to kill it automatically.`,
        );
        continue;
      }

      const result = stopPid(pid, port, command);
      if (result.stopped) {
        stoppedCount += 1;
        console.log(`[stop:dev] Stopped lingering dev server on port ${port} (PID ${pid}).`);
      } else if (result.error) {
        errors.push(result.error);
      }
    }
  }

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`[stop:dev] ${err}`);
    }
    process.exit(1);
  }

  if (stoppedCount === 0 && process.argv.length <= 2) {
    console.log(`[stop:dev] No lingering dev servers running on ports ${ports.join(', ')}.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
