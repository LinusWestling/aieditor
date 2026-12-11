import { PROVIDERS, type SessionSummary } from '@aieditor/shared';

/** Why a session's message and permission controls cannot be changed. */
export function sessionControlLock(
  s: Pick<SessionSummary, 'origin' | 'provider' | 'state' | 'statusLine'>,
): string | undefined {
  if (s.origin === 'subagent') return 'This sub-session is run by its parent';
  if (s.state !== 'error') return undefined;
  return s.statusLine === 'signed out'
    ? `Sign in to ${PROVIDERS[s.provider].label} to continue this session`
    : 'Resume the session to make changes';
}

/** Stop occupies the send button only while working with an empty box. */
export function composerButton(working: boolean, text: string, canStop: boolean): 'stop' | 'send' {
  return working && canStop && !text.trim() ? 'stop' : 'send';
}
