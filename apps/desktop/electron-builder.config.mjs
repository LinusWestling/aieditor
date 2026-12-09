import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as app from '../../packages/shared/src/app.ts';
import { versionFromGit } from '../../packages/shared/src/version.ts';
import { buildConfig } from '../../scripts/package/builder-config.mjs';

// Generated from APP_NAME (D20): nothing here names the product. Node 24 strips the types of app.ts.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const rootPkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

// electron-builder wants the exact installed Electron version, not the `^` range in package.json.
const electronVersion = createRequire(import.meta.url)('electron/package.json').version;

export default buildConfig(app, {
  // The release tag is the only version: CI passes it, a local package asks git, package.json is a last resort.
  version: process.env[app.envVar('BUILD_VERSION')] || versionFromGit(import.meta.dirname) || version,
  electronVersion,
  // The GitHub repo the releases (and the update feed) live in: CI provides it, else package.json.
  githubRepo: process.env.GITHUB_REPOSITORY || rootPkg.repository?.replace(/^github:/, ''),
});
