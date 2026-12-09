// `npm run dev`: daemon (Node, TS run directly, restarts on change) + Vite UI with HMR.
// One random desktop token per run, shared by both through the environment.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

// Node strips the types; app.ts has no imports, so the prefix always follows APP_NAME.
import { APP_ENV_PREFIX as PREFIX } from '../packages/shared/src/app.ts';

const env = {
  ...process.env,
  [`${PREFIX}_DEV`]: '1',
  [`${PREFIX}_DESKTOP_TOKEN`]:
    process.env[`${PREFIX}_DESKTOP_TOKEN`] || randomBytes(24).toString('base64url'),
  [`${PREFIX}_ALLOWED_ORIGINS`]: 'http://localhost:5173,http://127.0.0.1:5173',
};

const run = (name, cmd, args) => {
  const p = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  const tag = (line) => line && console.log(`[${name}] ${line}`);
  p.stdout.on('data', (d) => String(d).split('\n').forEach(tag));
  p.stderr.on('data', (d) => String(d).split('\n').forEach(tag));
  p.on('exit', (code) => {
    console.log(`[${name}] exited ${code}`);
    process.exit(code ?? 1);
  });
  return p;
};

const procs = [
  run('daemon', process.execPath, [
    '--conditions=development',
    '--watch',
    'packages/daemon/src/main.ts',
    '--dev',
  ]),
  run('ui', 'npm', ['run', 'dev', '-w', 'packages/ui']),
];
console.log('\n  UI (dev): http://localhost:5173  (token injected by Vite in dev)\n');
const stop = () => {
  for (const p of procs) p.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
