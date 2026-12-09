import path from 'node:path';
import type { FileChange, PermissionKind, PermissionOption, ToolKind } from '@aieditor/shared';
import { HUB_MCP_NAME } from '@aieditor/shared';
import { isWithin } from '../../../core/paths.ts';

/** Map Claude Code hook payloads (tool_name + tool_input) to the app's tool and permission model. */

type Input = Record<string, unknown>;
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

export function toolKind(name: string): ToolKind {
  if (name.startsWith(`mcp__${HUB_MCP_NAME}__`)) return 'hub';
  switch (name) {
    case 'Bash':
    case 'BashOutput':
    case 'KillShell':
      return 'execute';
    case 'Read':
    case 'NotebookRead':
      return 'read';
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return 'edit';
    case 'Grep':
    case 'Glob':
    case 'LS':
      return 'search';
    case 'WebFetch':
    case 'WebSearch':
      return 'fetch';
    case 'Task':
    case 'Agent':
      return 'agent';
    default:
      return 'other';
  }
}

export function toolPath(input: Input): string | undefined {
  return str(input.file_path) ?? str(input.notebook_path) ?? str(input.path);
}

/** One-line title in Claude's own style: `Bash(npm test)`, `Read(src/a.ts)`. */
export function toolTitle(name: string, input: Input, cwd: string): string {
  const rel = (p: string) => (path.isAbsolute(p) && isWithin(cwd, p) ? path.relative(cwd, p) : p);
  const arg =
    str(input.command) ??
    str(input.description) ??
    (toolPath(input) ? rel(toolPath(input) as string) : undefined) ??
    str(input.pattern) ??
    str(input.url) ??
    str(input.query) ??
    '';
  const short = name.startsWith('mcp__') ? name.split('__').slice(2).join('__') || name : name;
  return arg ? `${short}(${oneLine(arg, 120)})` : short;
}

export function oneLine(s: string, max: number): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Line counts for Edit / MultiEdit / Write, for the rail's "Changed files" (no revert in native mode). */
export function toolChanges(name: string, input: Input, cwd: string): FileChange[] | undefined {
  const p = toolPath(input);
  if (!p || toolKind(name) !== 'edit') return undefined;
  const lines = (s: unknown) => (typeof s === 'string' && s.length ? s.split('\n').length : 0);
  let additions = 0;
  let deletions = 0;
  if (name === 'Write') additions = lines(input.content);
  else if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    for (const e of input.edits as Input[]) {
      additions += lines(e.new_string);
      deletions += lines(e.old_string);
    }
  } else {
    additions = lines(input.new_string ?? input.new_source);
    deletions = lines(input.old_string);
  }
  const rel = path.isAbsolute(p) && isWithin(cwd, p) ? path.relative(cwd, p) : p;
  return [{ path: rel, additions, deletions, revertible: false }];
}

export function permissionKind(name: string, input: Input, cwd: string): PermissionKind {
  const kind = toolKind(name);
  if (kind === 'execute') return 'shell';
  if (kind === 'fetch') return 'network';
  if (kind === 'hub') return name.endsWith('spawn_session') ? 'spawn' : 'mcp';
  if (name.startsWith('mcp__')) return 'mcp';
  const p = toolPath(input);
  if (p && path.isAbsolute(p) && !isWithin(cwd, p)) return 'outside-repo';
  if (kind === 'edit') return 'edit';
  return 'other';
}

export const OPT_ALLOW = 'allow_once';
export const OPT_ALWAYS = 'allow_always';
export const OPT_DENY = 'reject_once';

/**
 * Card options. "Always" is offered only when Claude itself suggested rules, and it is applied
 * to this session only (never written to the user's settings files, D34).
 */
export function permissionOptions(hasSuggestions: boolean): PermissionOption[] {
  const opts: PermissionOption[] = [{ id: OPT_ALLOW, kind: 'allow_once', label: 'Allow once' }];
  if (hasSuggestions) opts.push({ id: OPT_ALWAYS, kind: 'allow_always', label: 'Allow for this session' });
  opts.push({ id: OPT_DENY, kind: 'reject_once', label: 'Deny' });
  return opts;
}

/** Stable key used to match a PermissionRequest to its PreToolUse / PostToolUse (no tool_use_id there). */
export function toolKey(agentId: string | undefined, name: string, input: unknown): string {
  return `${agentId ?? ''}\u0000${name}\u0000${stableJson(input)}`;
}

export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Tail of a tool response for the read-only output view. */
export function responseText(resp: unknown, max = 4000): string | undefined {
  if (resp === undefined || resp === null) return undefined;
  let s: string;
  if (typeof resp === 'string') s = resp;
  else if (typeof resp === 'object') {
    const o = resp as Record<string, unknown>;
    s = [str(o.stdout), str(o.stderr), str(o.output), str(o.content)].filter(Boolean).join('\n');
    if (!s) s = JSON.stringify(resp);
  } else s = String(resp);
  return s.length > max ? `…${s.slice(-max)}` : s;
}
