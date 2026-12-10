import path from 'node:path';

/** Canonical skills folder of a scope root: `<root>/.agents/skills`. */
export const agentsSkillsDir = (root: string): string => path.join(root, '.agents', 'skills');
