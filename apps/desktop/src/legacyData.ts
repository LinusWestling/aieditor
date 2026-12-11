import { existsSync, lstatSync, renameSync, symlinkSync } from 'node:fs';
import path from 'node:path';

/**
 * D41: the app was renamed, and Electron names its data folder after the app. On the first launch under
 * the new name, move the old folder over and leave a link at the old path, so absolute paths saved before
 * (chat images, session settings) still resolve. Does nothing once the new folder exists.
 * Must run before anything touches userData (the single-instance lock lives there).
 */
export function adoptLegacyData(
  appData: string,
  name: string,
  legacyNames: readonly string[],
): string | null {
  const dir = path.join(appData, name);
  if (existsSync(dir)) return null;
  for (const old of legacyNames) {
    const from = path.join(appData, old);
    // A case-only rename is the same folder on a case-insensitive disk: nothing to move.
    if (from.toLowerCase() === dir.toLowerCase()) continue;
    try {
      if (lstatSync(from).isSymbolicLink() || !lstatSync(from).isDirectory()) continue;
      renameSync(from, dir);
    } catch {
      continue;
    }
    try {
      symlinkSync(dir, from);
    } catch {
      // The data moved; only old absolute paths lose their way. Not worth failing the launch for.
    }
    return from;
  }
  return null;
}
