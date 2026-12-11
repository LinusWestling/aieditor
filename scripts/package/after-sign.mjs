// electron-builder `afterSign` hook (builder-config.mjs). Only for ad-hoc signed macOS builds (no certificate).
// An ad-hoc signature's designated requirement is the build's own hash, so the auto-updater (Squirrel.Mac,
// which installs only an update that satisfies the running app's requirement) refuses every new version.
// Re-sign the outer bundle with a requirement on the bundle id instead; nested code keeps its signatures.
// The update itself is still checked against the sha512 in latest-mac.yml, fetched over HTTPS.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** The requirement text every ad-hoc build of this app carries. */
export const adHocRequirement = (/** @type {string} */ appId) => `designated => identifier "${appId}"`;

/** @param {{ electronPlatformName: string, appOutDir: string, packager: any }} ctx */
export default async function afterSign(ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  if (ctx.packager.platformSpecificBuildOptions?.identity !== '-') return;
  const bundle = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', [
    '--force',
    '--sign',
    '-',
    '--preserve-metadata=entitlements,flags',
    `-r=${adHocRequirement(ctx.packager.appInfo.id)}`,
    bundle,
  ]);
}
