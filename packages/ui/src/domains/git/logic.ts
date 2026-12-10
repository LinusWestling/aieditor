/**
 * Last path segment, on either separator (Windows, D19); a directory entry (`app/`) keeps its trailing slash so it
 * never reads as empty.
 */
export const baseName = (p: string): string => {
  const dir = /[\\/]$/.test(p);
  const t = dir ? p.slice(0, -1) : p;
  return t.slice(Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\')) + 1) + (dir ? p.slice(-1) : '');
};

/** Parent folder of a repo-relative path; `.` at the top. */
export const dirName = (p: string): string => {
  const t = p.endsWith('/') ? p.slice(0, -1) : p;
  return t.includes('/') ? t.slice(0, t.lastIndexOf('/')) : '.';
};
