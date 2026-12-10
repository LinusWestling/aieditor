/**
 * Last-request-wins for async loads a component starts itself (a file read, a folder scan, a log tail): `begin()`
 * returns a check that stays true only until the next `begin()` or `cancel()`. Apply a result only while it holds,
 * so an older answer that lands last (after a repo, folder or config switch) never overwrites the newer one.
 */
export interface Latest {
  begin(): () => boolean;
  cancel(): void;
}

export function latest(): Latest {
  let seq = 0;
  return {
    begin() {
      const id = ++seq;
      return () => id === seq;
    },
    cancel() {
      seq++;
    },
  };
}
