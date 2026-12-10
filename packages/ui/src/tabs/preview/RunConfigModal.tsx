import { type DevServerConfig, REPO_CONFIG_DIR } from '@aieditor/shared';
import { useState } from 'react';
import { IconButton, Toggle } from '../../design/controls.tsx';
import { Icon } from '../../design/Icon.tsx';
import { Modal } from '../../design/Modal.tsx';

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'dev';

/** pv-dev-config: edit `.<APP_NAME>/run.json`. Env vars and cwd are preserved as-is. */
export function RunConfigModal({
  initial,
  onSave,
  onClose,
  canSave,
}: {
  initial: DevServerConfig[];
  onSave: (c: DevServerConfig[]) => void;
  onClose: () => void;
  canSave: boolean;
}) {
  const [rows, setRows] = useState<DevServerConfig[]>(initial.length ? initial : []);
  const set = (i: number, patch: Partial<DevServerConfig>) =>
    setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const valid = rows.every((r) => r.name.trim() && r.command.trim() && r.port >= 1 && r.port <= 65535);
  const save = () => {
    const used = new Set<string>();
    const out = rows.map((r) => {
      let id = r.id || slug(r.name);
      while (used.has(id)) id = `${id}-2`;
      used.add(id);
      return { ...r, id, name: r.name.trim(), command: r.command.trim() };
    });
    onSave(out);
  };
  return (
    <Modal
      title={
        <>
          Run configurations <span className="chip mono">{REPO_CONFIG_DIR}/run.json</span>
        </>
      }
      size="xl"
      onClose={onClose}
      testId="dev-config-modal"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn pri ${valid && canSave ? '' : 'dis'}`}
            onClick={() => valid && canSave && save()}
          >
            Save
          </button>
        </>
      }
    >
      <div className="t3 xs pv-runcfg">
        <span>Name</span>
        <span>Command</span>
        <span>Port</span>
        <span>Phone</span>
        <span />
      </div>
      {rows.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited positionally
        <div key={i} className="pv-runcfg">
          <label className="in">
            <input
              className="bare grow"
              value={r.name}
              onChange={(e) => set(i, { name: e.target.value })}
              aria-label="Name"
            />
          </label>
          <label className="in mono">
            <input
              className="bare grow"
              value={r.command}
              onChange={(e) => set(i, { command: e.target.value })}
              aria-label="Command"
            />
          </label>
          <label className="in mono">
            <input
              className="bare grow"
              value={r.port || ''}
              inputMode="numeric"
              onChange={(e) => set(i, { port: Number(e.target.value.replace(/\D/g, '')) })}
              aria-label="Port"
            />
          </label>
          <Toggle on={!!r.phone} onChange={(phone) => set(i, { phone })} label="Phone" />
          <IconButton
            icon="trash"
            label="Remove"
            size="s"
            ghost
            onClick={() => setRows((x) => x.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      <div>
        <button
          type="button"
          className="btn sm ghost"
          onClick={() => setRows((r) => [...r, { id: '', name: '', command: '', port: 3000 }])}
        >
          <Icon name="plus" size="s" />
          Add configuration
        </button>
      </div>
      <div className="t3 xs">
        “Phone” lets paired devices open this port through the proxy. Agents can read this file; starting a
        server from an agent still asks you.
      </div>
    </Modal>
  );
}
