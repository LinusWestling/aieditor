/**
 * Orchestration UI (W4), mounted by the Agent tab (W2) and the phone chat (W5):
 * - <SpawnCards requests={useSpawnRequests(session.id)} /> at the bottom of a session's chat
 * - <HubItemCard item viewer sessions onOpenSession /> for every ChatItem of kind 'hub'
 * - <AutoDelegateControl session sessions menuButton /> in the chat header
 * - <ChildBreadcrumb session sessions onOpenSession /> in a child's chat header (ag-child)
 * - <HandoffDialog session onClose onStarted /> from the limit banner (ag-limit → ag-handoff)
 */
export { AutoDelegateControl } from './AutoDelegate.tsx';
export { ChildBreadcrumb } from './ChildBreadcrumb.tsx';
export { HandoffDialog } from './HandoffDialog.tsx';
export { HubItemCard } from './HubItemCard.tsx';
export { SpawnCard, SpawnCards, TaskQuote } from './SpawnCard.tsx';
export { liveHubChildren, useRepoSessions, useSpawnRequests } from './useHub.ts';
