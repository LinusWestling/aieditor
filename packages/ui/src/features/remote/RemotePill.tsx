import { Icon } from '../../design/Icon.tsx';

/** Remote-access pill (st-remote shortcut). W5 owns this folder: status from remote.status + remote.status events. */
export function RemotePill() {
  return (
    <button type="button" className="pill ghost desk" title="Remote access: off">
      <span className="dot idle" />
      <Icon name="phone" size="s" />
    </button>
  );
}
