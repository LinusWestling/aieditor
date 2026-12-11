// Picks the version a push to main releases as (D43). Run by .github/workflows/version.yml:
//   PR_BODY="<description of the merged PR>" node scripts/version/next-version.mjs   -> prints X.Y.Z
// A line "Version: X.Y.Z" in the PR description wins when it is newer than the latest release;
// otherwise the latest vX.Y.Z tag's patch number goes up by one.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** [major, minor, patch] or null for anything that is not a plain X.Y.Z with parts that can count up. */
export function parse(v) {
  const m = SEMVER.exec(v.trim());
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3])];
  // Each part must still count up by one exactly (JavaScript numbers lose precision past 2^53).
  return parts.every((n) => Number.isSafeInteger(n + 1)) ? parts : null;
}

export function compare(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** The version the PR description asks for ("Version: 0.2.0"), or null. */
export function suggested(body) {
  const m = /^[\s>*_-]*version\s*[*_]*:[*_]*\s*`?(v?\d+\.\d+\.\d+)`?\s*$/im.exec(body ?? '');
  return m ? parse(m[1]) : null;
}

/** Next release from the existing tags and the merged PR's description. */
export function nextVersion(tags, body) {
  const latest = tags.map(parse).filter(Boolean).sort(compare).at(-1) ?? [0, 0, 0];
  const wish = suggested(body);
  if (wish && compare(wish, latest) > 0) return { version: wish.join('.'), from: 'pr' };
  const [major, minor, patch] = latest;
  return { version: `${major}.${minor}.${patch + 1}`, from: wish ? 'ignored-not-newer' : 'patch' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const tags = execFileSync('git', ['tag', '--list', 'v*'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const { version, from } = nextVersion(tags, process.env.PR_BODY);
  if (from === 'ignored-not-newer')
    console.error('The version in the PR is not newer than the latest release; using the next patch.');
  process.stdout.write(version);
}
