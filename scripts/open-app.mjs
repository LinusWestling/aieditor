// `npm run app [-- --rebuild]`: open the packaged app for this computer (OS + CPU), built from this checkout.
// Builds only when the checkout changed since the last build, so the second run opens it straight away.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME, APP_SLUG } from '../packages/shared/src/app.ts';
import { buildStamp, localAppPath } from './package/localApp.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const release = path.join(root, 'apps/desktop/release');
const { platform, arch } = process;
const app = localAppPath({ platform, arch, productName: APP_NAME, slug: APP_SLUG, release });
const stampFile = path.join(release, `.built-${platform}-${arch}`);

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const stamp = buildStamp(git('rev-parse', 'HEAD'), git('status', '--porcelain'));
const read = (f) => {
  try {
    return readFileSync(f, 'utf8');
  } catch {
    return null;
  }
};

if (process.argv.includes('--rebuild') || !existsSync(app) || read(stampFile) !== stamp) {
  console.log(`Building ${APP_NAME} for ${platform}-${arch}. Quit ${APP_NAME} first if it is open.`);
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/package/package.mjs'), 'dir'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
  if (!existsSync(app)) {
    console.error(`Built, but no app at ${app}`);
    process.exit(1);
  }
  writeFileSync(stampFile, stamp);
} else {
  console.log(`${APP_NAME} is up to date with this checkout.`);
}

console.log(`Opening ${app}`);
if (platform === 'darwin') spawnSync('open', [app], { stdio: 'inherit' });
else spawn(app, [], { detached: true, stdio: 'ignore' }).unref();
