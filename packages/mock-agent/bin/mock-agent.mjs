#!/usr/bin/env node
// Runs the TypeScript entry directly (Node >= 24 type stripping) with the dev condition,
// so @aieditor/shared resolves to its sources and nothing needs a build.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const r = spawnSync(process.execPath, ['--conditions=development', entry, ...process.argv.slice(2)], {
  stdio: 'inherit',
});
process.exit(r.status ?? 1);
