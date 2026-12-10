/** Last path segment; a directory entry (`app/`) keeps its trailing slash so it never reads as empty. */
export const baseName = (p: string): string => {
  const dir = p.endsWith('/');
  const t = dir ? p.slice(0, -1) : p;
  return t.slice(t.lastIndexOf('/') + 1) + (dir ? '/' : '');
};

/** Parent folder of a repo-relative path; `.` at the top. */
export const dirName = (p: string): string => {
  const t = p.endsWith('/') ? p.slice(0, -1) : p;
  return t.includes('/') ? t.slice(0, t.lastIndexOf('/')) : '.';
};
