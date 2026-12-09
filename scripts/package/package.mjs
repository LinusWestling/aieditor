/**
 * Packaging entry (D19). One command per target; builds incrementally, bundles, then runs electron-builder
 * with the config generated from APP_NAME (apps/desktop/electron-builder.config.mjs). Output: apps/desktop/release/.
 *
 *   node scripts/package/package.mjs dir            unpacked app for this OS + CPU, unsigned (fast)
 *   node scripts/package/package.mjs mac            dmg + zip (signed/notarized only when the env has the secrets)
 *   node scripts/package/package.mjs win [--store-release]   appx (needs the Store identity env for --store-release)
 *   node scripts/package/package.mjs linux          AppImage
 * Extra flags after the target go to electron-builder (e.g. `mac --universal`).
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as app from '../../packages/shared/src/app.ts';
import { missingStoreEnv } from './builder-config.mjs';
import { bundleDaemon } from './bundle-daemon.mjs';
import { bundleShell } from './bundle-shell.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const desktop = path.join(root, 'apps/desktop');
const [target, ...rest] = process.argv.slice(2);
const storeRelease = rest.includes('--store-release');
const extra = rest.filter((a) => a !== '--store-release');

const TARGETS = {
  dir: () => [
    '--dir',
    process.platform === 'darwin' ? '--mac' : process.platform === 'win32' ? '--win' : '--linux',
    `--${process.arch}`,
  ],
  mac: () => ['--mac'],
  win: () => ['--win'],
  linux: () => ['--linux'],
};
if (!target || !(target in TARGETS)) {
  console.error(
    `usage: package.mjs <${Object.keys(TARGETS).join('|')}> [--store-release] [electron-builder flags]`,
  );
  process.exit(2);
}

if (target === 'win') {
  const missing = missingStoreEnv(app);
  if (missing.length) {
    const msg = `Windows Store identity not set: ${missing.join(', ')}. The package would carry placeholder values.`;
    if (storeRelease) {
      console.error(`refusing --store-release: ${msg}`);
      process.exit(1);
    }
    console.warn(`warning: ${msg} Fine for a local test package, never upload it.`);
  }
} else if (storeRelease) {
  console.error('--store-release only applies to the win target');
  process.exit(2);
}

/** @param {string} cmd @param {string[]} args @param {string} cwd */
function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', env: process.env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
run(npm, ['run', 'build'], root); // shared, daemon, ui, desktop: incremental (tsc) / vite
await bundleDaemon();
await bundleShell();
const builder = path.join(
  root,
  'node_modules/.bin',
  process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder',
);
run(
  builder,
  [
    '--config',
    'electron-builder.config.mjs',
    '--publish',
    'never',
    ...TARGETS[/** @type {keyof typeof TARGETS} */ (target)](),
    ...extra,
  ],
  desktop,
);
console.log(`\nDone: ${path.join(desktop, 'release')}`);
