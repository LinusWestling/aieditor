export const SETTINGS_SECTIONS = [
  ['agents', 'agent', 'Agents', 'Connections and defaults for new sessions.'],
  ['approvals', 'shield', 'Approvals', 'Choose what agents may do without asking.'],
  ['limits', 'clock', 'Limits', 'Manage concurrent sessions, sub-agents and usage warnings.'],
  ['notifications', 'bell', 'Notifications', 'Push alerts on paired devices.'],
  ['knowledge', 'skill', 'Knowledge', 'Skills, instructions and repository memory.'],
  ['remote', 'phone', 'Remote & devices', 'Connect to this computer from another device.'],
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number][0];
