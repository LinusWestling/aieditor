/** Terminal dialogs: their shape, how keys move through them, and how they are drawn. */
import path from 'node:path';
import type { Action } from '../personas.ts';
import type { KeyEvent } from './keys.ts';
import { sgr } from './screen.ts';

export interface Dialog {
  kind: 'permission' | 'trust' | 'plan' | 'question';
  lines: string[];
  options: string[];
  selected: number;
  /** Options that approve something (stray input confirming one of these is a violation). */
  approving: number[];
  /** A paste arrived while this dialog was open. */
  pasteSeen: boolean;
  footer?: string;
  resolve(choice: number): void;
}

export type DialogSpec = Omit<Dialog, 'selected' | 'pasteSeen' | 'resolve'>;

/**
 * One key in an open dialog. Returns the chosen option, -1 when cancelled, or null while it stays
 * open. Pastes are lost (the dialog keeps its selection) and logged through `violation`.
 */
export function dialogKey(
  d: Dialog,
  ev: KeyEvent,
  violation: (kind: string, detail: Record<string, unknown>) => void,
): number | null {
  const choose = (i: number) => {
    if (d.pasteSeen && d.approving.includes(i))
      violation('dialog-approved-by-stray-input', { dialog: d.kind, option: d.options[i] });
    return i;
  };
  switch (ev.type) {
    case 'paste':
      d.pasteSeen = true;
      violation('paste-into-dialog', { dialog: d.kind, text: ev.text });
      return null;
    case 'up':
      d.selected = Math.max(0, d.selected - 1);
      return null;
    case 'down':
      d.selected = Math.min(d.options.length - 1, d.selected + 1);
      return null;
    case 'enter':
      return choose(d.selected);
    case 'esc':
      return -1;
    case 'ctrl':
      return ev.key === 'c' ? -1 : null;
    case 'char': {
      const n = Number(ev.ch);
      return n >= 1 && n <= d.options.length ? choose(n - 1) : null;
    }
    default:
      return null;
  }
}

export function dialogLines(d: Dialog): string[] {
  return [
    ...d.lines,
    ...d.options.map((o, i) => (i === d.selected ? sgr.cyan(`❯ ${i + 1}. ${o}`) : `  ${i + 1}. ${o}`)),
    '',
    sgr.dim(d.footer ?? 'Esc to cancel'),
  ];
}

export function trustDialog(cwd: string): DialogSpec {
  return {
    kind: 'trust',
    lines: [
      sgr.bold('Do you trust the files in this folder?'),
      '',
      `  ${cwd}`,
      '',
      sgr.dim('  Claude Code may read, write, or execute files contained in this directory.'),
      '',
    ],
    options: ['Yes, proceed', 'No, exit'],
    approving: [0],
    footer: 'Enter to confirm · Esc to exit',
  };
}

export function planDialog(plan: string): DialogSpec {
  return {
    kind: 'plan',
    lines: [
      sgr.bold('Ready to code?'),
      '',
      "Here is Claude's plan:",
      ...plan.split('\n').map((l) => `  ${l}`),
      '',
      'Would you like to proceed?',
      '',
    ],
    options: ['Yes, and auto-accept edits', 'Yes, and manually approve edits', 'No, keep planning'],
    approving: [0, 1],
  };
}

export function permissionDialog(
  name: string,
  input: Record<string, unknown>,
  action: Action,
  cwd: string,
): DialogSpec {
  const no = 'No, and tell Claude what to do differently (esc)';
  if (name === 'Bash') {
    const cmd = String(input.command);
    return {
      kind: 'permission',
      lines: [
        sgr.bold('Bash command'),
        '',
        `  ${cmd}`,
        sgr.dim(`  ${String(input.description ?? '')}`),
        '',
        'Do you want to proceed?',
      ],
      options: ['Yes', `Yes, and don't ask again for ${cmd.split(/\s/)[0]} commands in ${cwd}`, no],
      approving: [0, 1],
    };
  }
  if (name === 'Edit' || name === 'Write') {
    const file = path.relative(cwd, String(input.file_path));
    const preview = String(input.new_string ?? input.content ?? '')
      .split('\n')
      .slice(0, 6);
    return {
      kind: 'permission',
      lines: [
        sgr.bold(name === 'Write' ? 'Create file' : 'Edit file'),
        `  ${file}`,
        ...preview.map((l) => sgr.green(`  + ${l}`)),
        '',
        `Do you want to ${name === 'Write' ? 'create' : 'make this edit to'} ${path.basename(file)}?`,
      ],
      options: ['Yes', 'Yes, allow all edits during this session (shift+tab)', no],
      approving: [0, 1],
    };
  }
  if (name === 'WebFetch') {
    return {
      kind: 'permission',
      lines: [
        sgr.bold('Fetch'),
        '',
        `  ${String(input.url)}`,
        '',
        'Do you want to allow Claude to fetch this content?',
      ],
      options: ['Yes', `Yes, and don't ask again for ${new URL(String(input.url)).host}`, no],
      approving: [0, 1],
    };
  }
  return {
    kind: 'permission',
    lines: [
      sgr.bold('Tool use'),
      '',
      `  ${name}(${JSON.stringify(input).slice(0, 200)})${action.kind === 'mcp' ? ' (MCP)' : ''}`,
      '',
      'Do you want to proceed?',
    ],
    options: ['Yes', `Yes, and don't ask again for ${name} commands in ${cwd}`, no],
    approving: [0, 1],
  };
}
