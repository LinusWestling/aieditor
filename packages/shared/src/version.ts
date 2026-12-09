import { execFileSync } from 'node:child_process';

/**
 * The app's version has one source: the latest `vX.Y.Z` release tag. Installers get it from the tag
 * (the release workflow passes it to electron-builder); a checkout asks git here, so `v0.1.1` reads
 * `0.1.1` and a few commits later `0.1.1-3-gabc1234`. Node only: the UI gets the version from the daemon.
 */
export function versionFromGit(cwd: string): string | undefined {
  try {
    const tag = execFileSync('git', ['describe', '--tags', '--match', 'v[0-9]*'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    }).trim();
    return tag.replace(/^v/, '') || undefined;
  } catch {
    return undefined;
  }
}
