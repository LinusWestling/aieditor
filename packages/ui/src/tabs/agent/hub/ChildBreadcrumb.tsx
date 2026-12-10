import type { SessionSummary } from '@aieditor/shared';

/** ag-child: "↑ <parent title>" in a child's chat header, back to its parent. */
export function ChildBreadcrumb({
  session,
  sessions,
  onOpenSession,
}: {
  session: SessionSummary;
  sessions: SessionSummary[];
  onOpenSession: (sessionId: string) => void;
}) {
  if (!session.parentId) return null;
  const parent = sessions.find((s) => s.id === session.parentId);
  return (
    <button
      type="button"
      className="bare"
      onClick={() => onOpenSession(session.parentId as string)}
      data-testid="child-breadcrumb"
    >
      <span className="acc">↑ {parent?.title ?? 'parent session'}</span>
    </button>
  );
}
