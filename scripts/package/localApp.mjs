/**
 * `npm run app`: the packaged app for this computer, built from this checkout. Pure helpers here (tested);
 * scripts/open-app.mjs does the building and opening.
 */
import path from 'node:path';

/**
 * Where `package.mjs dir` (electron-builder --dir) puts the app for this OS + CPU, and the file to start.
 * electron-builder names the folder after the platform and adds the arch unless it is the default (x64).
 * @param {{ platform: string, arch: string, productName: string, slug: string, release: string }} o
 */
export function localAppPath({ platform, arch, productName, slug, release }) {
  const a = arch === 'x64' ? '' : `-${arch}`;
  if (platform === 'darwin') return path.join(release, `mac${a}`, `${productName}.app`);
  if (platform === 'win32') return path.join(release, `win${a}-unpacked`, `${productName}.exe`);
  return path.join(release, `linux${a}-unpacked`, slug);
}

/**
 * What the app was built from: the commit plus any uncommitted changes, so an edit triggers a rebuild.
 * @param {string} head `git rev-parse HEAD`
 * @param {string} status `git status --porcelain` (release/ is gitignored, so building does not change it)
 */
export function buildStamp(head, status) {
  return `${head.trim()}\n${status.trim()}`;
}
