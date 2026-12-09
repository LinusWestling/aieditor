import type { AgentBackendInfo, ApprovalMode, ProviderId } from '@aieditor/shared';
import {
  forwardRef,
  type ReactNode,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Icon } from '../../design/Icon.tsx';
import { ModeMenu, ModePill, nextMode } from './Modes.tsx';
import { ProviderDot } from './ProviderDot.tsx';
import { SlashMenu, skillInsert, slashMatches, slashQuery, useSkills } from './SlashMenu.tsx';

export interface ComposerImage {
  mimeType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  data: string;
}

const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_IMAGES = 5;
const MAX_BYTES = 10 * 1024 * 1024;

function readImage(f: File): Promise<ComposerImage> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(r.error);
    r.onload = () =>
      resolve({ mimeType: f.type as ComposerImage['mimeType'], data: String(r.result).split(',')[1] ?? '' });
    r.readAsDataURL(f);
  });
}

export interface ComposerHandle {
  focus: (placeholder?: string) => void;
}

/**
 * The composer under every chat: text, approval-mode pill (ag-mode, ⇧⇥), agent/model pill,
 * stop (esc) and send (⏎). `picker` replaces the agent pill (ag-empty: pick who does it).
 */
export const Composer = forwardRef<
  ComposerHandle,
  {
    placeholder: string;
    mode: ApprovalMode;
    info: AgentBackendInfo | undefined;
    provider: ProviderId;
    model?: string | undefined;
    working: boolean;
    disabled?: boolean;
    picker?: ReactNode;
    /** More quiet controls after the mode pill (the draft chat's workspace choice). */
    extra?: ReactNode;
    /** Called as the text changes (a draft with text is kept when the user looks elsewhere). */
    onText?: (text: string) => void;
    /** Escape in an empty box (the draft chat discards itself). */
    onEscapeEmpty?: () => void;
    /** Set to let the user attach images (button, paste, drop); onSend then gets them as 2nd argument. */
    attach?: boolean;
    onSend: (text: string, images?: ComposerImage[]) => Promise<boolean> | boolean;
    onStop?: () => void;
    onMode: (m: ApprovalMode) => void;
  }
>(function Composer(p, ref) {
  const [text, setText] = useState('');
  const onText = p.onText;
  // biome-ignore lint/correctness/useExhaustiveDependencies: report text changes only
  useEffect(() => onText?.(text), [text]);
  const [menu, setMenu] = useState(false);
  // `/word` at the start of the box lists the skills this agent can use (esc hides it until the text changes).
  const skills = useSkills();
  const sq = slashQuery(text);
  const [slashOff, setSlashOff] = useState<string | null>(null);
  const [slashAt, setSlashAt] = useState(0);
  const slashItems = sq !== null && slashOff !== text ? slashMatches(skills, p.provider, sq) : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: back to the first match as the query changes
  useEffect(() => setSlashAt(0), [sq]);
  const pickSkill = (s: (typeof skills)[number]) => {
    setText(skillInsert(s, p.provider));
    ta.current?.focus();
  };
  const [ph, setPh] = useState<string | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const [imgs, setImgs] = useState<ComposerImage[]>([]);
  const [imgErr, setImgErr] = useState('');
  const addFiles = async (files: File[]) => {
    if (!p.attach) return;
    const ok = files.filter((f) => IMG_TYPES.includes(f.type));
    if (!ok.length) return;
    if (ok.some((f) => f.size > MAX_BYTES)) setImgErr('Images must be under 10 MB');
    else setImgErr('');
    const fit = ok.filter((f) => f.size <= MAX_BYTES);
    const read = await Promise.all(fit.map(readImage));
    setImgs((cur) => [...cur, ...read].slice(0, MAX_IMAGES));
  };
  useImperativeHandle(ref, () => ({
    focus: (placeholder) => {
      if (placeholder) setPh(placeholder);
      ta.current?.focus();
    },
  }));
  // Grow with the text (up to ~40% of the window), back to one line after sending.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the text changes
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, Math.max(120, window.innerHeight * 0.4))}px`;
  }, [text]);
  const send = async () => {
    const t = text.trim();
    if (!t || p.disabled) return;
    if (await p.onSend(t, imgs.length ? imgs : undefined)) {
      setText('');
      setImgs([]);
      setPh(null);
    }
  };
  return (
    <div
      className="cmp ag-cmp"
      style={{ position: 'relative' }}
      data-testid="composer"
      onDragOver={(e) => p.attach && e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (!p.attach || !e.dataTransfer.files.length) return;
        e.preventDefault();
        void addFiles([...e.dataTransfer.files]);
      }}
    >
      {imgs.length > 0 && (
        <div
          style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '6px 8px 0' }}
          data-testid="attachments"
        >
          {imgs.map((im, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: attachments have no id
            <span key={i} style={{ position: 'relative' }}>
              <img
                alt="attachment"
                src={`data:${im.mimeType};base64,${im.data}`}
                style={{ height: 48, borderRadius: 6, display: 'block' }}
              />
              <button
                type="button"
                title="Remove"
                aria-label="Remove image"
                onClick={() => setImgs((c) => c.filter((_, j) => j !== i))}
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  width: 16,
                  height: 16,
                  borderRadius: 8,
                  lineHeight: '14px',
                  padding: 0,
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {imgErr && (
        <div className="xs t2" style={{ padding: '4px 8px 0' }}>
          {imgErr}
        </div>
      )}
      {menu && (
        <ModeMenu
          cur={p.mode}
          info={p.info}
          provider={p.provider}
          onPick={(m) => {
            setMenu(false);
            p.onMode(m);
          }}
          onClose={() => setMenu(false)}
        />
      )}
      {slashItems && (
        <SlashMenu
          items={slashItems}
          provider={p.provider}
          active={Math.min(slashAt, Math.max(0, slashItems.length - 1))}
          onPick={pickSkill}
          onHover={setSlashAt}
        />
      )}
      <textarea
        ref={ta}
        placeholder={ph ?? p.placeholder}
        value={text}
        rows={1}
        disabled={p.disabled}
        aria-label="Message"
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
          if (p.attach && files.length) {
            e.preventDefault();
            void addFiles(files);
          }
        }}
        onKeyDown={(e) => {
          if (slashItems?.length) {
            const n = slashItems.length;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setSlashAt((i) => (Math.min(i, n - 1) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
              return;
            }
            if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
              e.preventDefault();
              const s = slashItems[Math.min(slashAt, n - 1)];
              if (s) pickSkill(s);
              return;
            }
          }
          if (slashItems && e.key === 'Escape') {
            e.preventDefault();
            setSlashOff(text);
            return;
          }
          if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            void send();
          } else if (e.key === 'Tab' && e.shiftKey) {
            e.preventDefault();
            p.onMode(nextMode(p.mode, p.info));
          } else if (e.key === 'Escape' && p.working && p.onStop) {
            e.preventDefault();
            p.onStop();
          } else if (e.key === 'Escape' && !text && p.onEscapeEmpty && !document.querySelector('.cmp .pop')) {
            e.preventDefault();
            p.onEscapeEmpty();
          }
        }}
      />
      <div className="ft">
        {p.attach ? (
          <>
            <input
              ref={fileIn}
              type="file"
              accept={IMG_TYPES.join(',')}
              multiple
              hidden
              onChange={(e) => {
                void addFiles([...(e.target.files ?? [])]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="btn icon sm ghost"
              title="Attach image"
              data-testid="attach"
              onClick={() => fileIn.current?.click()}
            >
              <Icon name="clip" size="s" />
            </button>
          </>
        ) : (
          <span className="btn icon sm ghost" title="Attach file" style={{ opacity: 0.4 }}>
            <Icon name="clip" size="s" />
          </span>
        )}
        <button
          type="button"
          className="btn icon sm ghost"
          title="Skills (type / in the box)"
          aria-label="Skills"
          data-testid="slash-btn"
          onClick={() => {
            setSlashOff(null);
            if (slashQuery(text) === null) setText('/');
            ta.current?.focus();
          }}
        >
          <Icon name="slash" size="s" />
        </button>
        <ModePill mode={p.mode} onClick={() => setMenu((m) => !m)} />
        {p.extra}
        <span className="sp" />
        {p.picker ?? (
          <span className="pill ghost sm ag-cmp-agent" style={{ height: 26 }}>
            <ProviderDot provider={p.provider} />
            <span className="xs t2 ell" title={p.model || 'CLI default model'}>
              {p.model || p.info?.backend.replace(/-acp$/, '') || 'default'}
            </span>
          </span>
        )}
        {p.working && p.onStop && (
          <button type="button" className="stopb" title="Stop (esc)" onClick={p.onStop} data-testid="stop">
            <i />
          </button>
        )}
        <button
          type="button"
          className={`send${text.trim() && !p.disabled ? '' : ' off'}`}
          title="Send (⏎)"
          onClick={() => void send()}
          data-testid="send"
        >
          <Icon name="send" size="s" />
        </button>
      </div>
    </div>
  );
});
