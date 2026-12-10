import { DiscardModal, type DiscardTarget } from './DiscardModal.tsx';
import { MergeModal } from './MergeModal.tsx';
import { PromptModal } from './PromptModal.tsx';
import { ShortcutsModal } from './ShortcutsModal.tsx';
import { StashModal } from './StashModal.tsx';
import type { useGit } from './useGit.ts';

/** The one dialog the review tab shows at a time. */
export type ReviewModal = null | 'stash' | 'merge' | 'keys' | 'newbranch' | { discard: DiscardTarget };

export function ReviewModals({
  modal,
  onClose,
  changedCount,
  branch,
  run,
  onDiscard,
}: {
  modal: ReviewModal;
  onClose: () => void;
  changedCount: number;
  branch: string | null;
  run: ReturnType<typeof useGit>;
  onDiscard: (t: DiscardTarget) => void;
}) {
  if (modal === null) return null;
  if (typeof modal === 'object') {
    return (
      <DiscardModal
        target={modal.discard}
        onCancel={onClose}
        onConfirm={() => {
          onClose();
          onDiscard(modal.discard);
        }}
      />
    );
  }
  switch (modal) {
    case 'stash':
      return <StashModal changedCount={changedCount} run={run} onClose={onClose} />;
    case 'keys':
      return <ShortcutsModal onClose={onClose} />;
    case 'merge':
      return <MergeModal current={branch} run={run} onClose={onClose} />;
    case 'newbranch':
      return (
        <PromptModal
          title="New branch from here"
          label="Name"
          placeholder="feat/my-branch"
          confirm="Create & switch"
          onClose={onClose}
          onSubmit={async (name) => {
            onClose();
            await run('git.branch.create', { name, checkout: true });
          }}
        />
      );
  }
}
