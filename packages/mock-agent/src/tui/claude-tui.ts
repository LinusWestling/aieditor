/** Fake interactive `claude` for the PTY (ARCHITECTURE §7.2). Lands in W0 drop 2. */
export async function runClaudeTui(_argv: string[]): Promise<void> {
  process.stderr.write('mock-agent claude-tui: not in this build yet (W0 drop 2)\n');
  process.exit(2);
}
