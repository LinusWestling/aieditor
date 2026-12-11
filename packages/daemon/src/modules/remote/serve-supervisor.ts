import { spawn } from 'node:child_process';

const [, , command, ...args] = process.argv;
if (!command) throw new Error('Serve supervisor needs a command');

// Only the daemon holds the write end of stdin. EOF also arrives if it is killed during an
// update or crashes. Serve's own process exit releases its foreground listener in Tailscale.
const child = spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
let forceKill: NodeJS.Timeout | undefined;
const stop = () => {
  if (forceKill || child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  forceKill = setTimeout(() => child.kill('SIGKILL'), 1000);
  child.kill('SIGTERM');
};
process.stdin.once('end', stop);
process.stdin.once('close', stop);
process.stdin.once('error', stop);
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.stdin.resume();

child.on('error', (error) => console.error(error.message));
child.once('close', (code) => {
  clearTimeout(forceKill);
  process.stdin.destroy();
  process.exitCode = code ?? 1;
});
