import { APP_NAME } from '@aieditor/shared';

/** The in-app "Getting started" checklist (D42): which steps are done, from facts the app already has. */

export type StepId = 'repo' | 'agent' | 'task' | 'review' | 'preview' | 'phone';

export interface ChecklistFacts {
  /** Repositories or folders opened so far. */
  repos: number;
  /** Agents installed and signed in. */
  agentsReady: number;
  /** Sessions ever started (archived ones count). */
  sessions: number;
  /** The Code review tab was opened once (settings.checklist.reviewed). */
  reviewed: boolean;
  /** The Preview tab was opened once (settings.checklist.previewed). */
  previewed: boolean;
  /** A phone is paired. */
  phone: boolean;
}

export interface Step {
  id: StepId;
  title: string;
  hint: string;
  /** Label of the button that takes the user there. */
  action: string;
  done: boolean;
  optional: boolean;
}

const COPY: Record<StepId, { title: string; hint: string; action: string; optional?: true }> = {
  repo: { title: 'Open a project', hint: 'Agents work on your code right where it is.', action: 'Open' },
  agent: {
    title: 'Connect an agent',
    hint: 'Claude Code, Codex, Gemini, Kimi Code or MiniMax Code. Each keeps its own sign-in.',
    action: 'Connect',
  },
  task: {
    title: 'Give it a first task',
    hint: 'Describe it in plain words. You approve what it does as it goes.',
    action: 'Write a task',
  },
  review: {
    // Counts as done when the tab is opened, so the step promises no more than that.
    title: 'Look at Code review',
    hint: 'Where you see every file an agent changed, side by side, before you keep it.',
    action: 'Open Code review',
  },
  preview: {
    title: 'Try Preview',
    hint: `Run your app and see the result without leaving ${APP_NAME}.`,
    action: 'Open Preview',
    optional: true,
  },
  phone: {
    title: 'Use it from your phone',
    hint: 'Approve steps and follow along while you are away from the desk.',
    action: 'Set up',
    optional: true,
  },
};

const ORDER: StepId[] = ['repo', 'agent', 'task', 'review', 'preview', 'phone'];

/** Pure: the steps in order, how many of the required ones are done, and whether anything is left. */
export function checklist(f: ChecklistFacts): {
  steps: Step[];
  done: number;
  required: number;
  /** Every step done, optional ones too: nothing left to show. */
  allDone: boolean;
  /** The first step not done yet (the one to highlight). */
  next: StepId | null;
} {
  const isDone: Record<StepId, boolean> = {
    repo: f.repos > 0,
    agent: f.agentsReady > 0,
    task: f.sessions > 0,
    review: f.reviewed,
    preview: f.previewed,
    phone: f.phone,
  };
  const steps = ORDER.map((id) => ({
    id,
    ...COPY[id],
    optional: COPY[id].optional === true,
    done: isDone[id],
  }));
  const req = steps.filter((s) => !s.optional);
  return {
    steps,
    done: req.filter((s) => s.done).length,
    required: req.length,
    allDone: steps.every((s) => s.done),
    next: steps.find((s) => !s.done)?.id ?? null,
  };
}

/** Example first tasks on the empty new-session screen: clicking one fills the composer. */
export const STARTER_TASKS: readonly { label: string; text: string }[] = [
  {
    label: 'Explain this project',
    text: 'Give me a short tour of this project: what it does, how it is organised, and where to start reading.',
  },
  {
    label: 'Find a bug',
    text: 'Look for one likely bug in this project, explain it, and propose a fix. Ask before changing anything.',
  },
  {
    label: 'Add tests',
    text: 'Find an important piece of code with few or no tests and add tests for it. Run them and show the result.',
  },
  {
    label: 'Improve the README',
    text: 'Read the README and the code, then improve the README so a new developer can set the project up.',
  },
];
