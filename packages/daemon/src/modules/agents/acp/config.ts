import type { ApprovalMode } from '@aieditor/shared';
import { RpcFailure } from '../../../core/errors.ts';
import type { BackendSink, BackendStartOptions, RelaunchOpts } from '../backend.ts';
import type { AcpBackend } from './backend.ts';
import { sys } from './items.ts';
import type { JsonRpcPeer } from './jsonrpc.ts';
import { nearestEffort, readEfforts, readModels } from './options.ts';
import { nativeMode } from './profiles.ts';
import type { AcpConfigOption, AcpSessionSetup } from './types.ts';

/** One live session's approval mode, model and effort: what the agent advertised and how to switch them. */
export class SessionConfig {
  #backend: AcpBackend;
  #peer: JsonRpcPeer;
  #sink: BackendSink;
  #sessionId: () => string;
  #configOptions: AcpConfigOption[] = [];
  #modes: string[] = [];
  /** How this CLI switches model: a config option id, `set_model` (unstable `models` field), or not at all. */
  #modelVia: { configId: string } | 'set_model' | null = null;
  #model: string | undefined;
  /** The agent's `thought_level` config option id, when it has one. */
  #effortConfigId: string | undefined;
  #effort: string | undefined;

  constructor(backend: AcpBackend, peer: JsonRpcPeer, sink: BackendSink, sessionId: () => string) {
    this.#backend = backend;
    this.#peer = peer;
    this.#sink = sink;
    this.#sessionId = sessionId;
  }

  /** Advertised native mode ids (modes or mode config option). */
  get modes(): string[] {
    return this.#modes;
  }

  /** What session/new, load or resume returned. */
  read(setup: AcpSessionSetup) {
    if (setup.configOptions) this.#configOptions = setup.configOptions;
    this.#readModel(setup);
    this.#readEffort(setup);
    const modeOpt = this.#configOptions.find((o) => o.category === 'mode' && o.type !== 'boolean');
    if (modeOpt?.options) {
      this.#modes = modeOpt.options.flatMap((o) =>
        'group' in o ? o.options.map((x) => x.value) : [o.value],
      );
    } else if (setup.modes?.availableModes) {
      this.#modes = setup.modes.availableModes.map((m) => m.id);
    }
  }

  /** A config_option_update from the agent. */
  update(opts: AcpConfigOption[]) {
    this.#configOptions = opts;
    this.#readModel({ configOptions: opts });
    this.#readEffort({ configOptions: opts });
  }

  /** Apply the mode, model and effort the session was started with; misses become chat notices. */
  async applyStart(opts: BackendStartOptions): Promise<void> {
    await this.setMode(opts.mode, true);
    const want = opts.model;
    if (want && want !== this.#model) {
      await this.setModel(want).catch((e: unknown) => {
        const why = e instanceof Error ? e.message : String(e);
        this.#sink.item(
          'append',
          sys(
            'warn',
            `Could not switch to model "${want}": ${why}. It runs on ${this.#model ?? 'its default'}.`,
            'model',
          ),
        );
      });
    }
    const asked = opts.effort;
    const levels = readEfforts({ configOptions: this.#configOptions })?.efforts ?? [];
    const wantEffort = asked ? nearestEffort(asked, levels) : undefined;
    if (asked && wantEffort && wantEffort !== asked)
      this.#sink.item(
        'append',
        sys(
          'info',
          `This model has no effort "${asked}"; using "${wantEffort}", the closest it offers.`,
          'effort',
        ),
      );
    if (wantEffort && wantEffort !== this.#effort) {
      await this.setEffort(wantEffort).catch((e: unknown) => {
        const why = e instanceof Error ? e.message : String(e);
        this.#sink.item(
          'append',
          sys(
            'warn',
            `Could not set effort "${wantEffort}": ${why}. It runs on ${this.#effort ?? 'its default'}.`,
            'effort',
          ),
        );
      });
    }
  }

  async setMode(mode: ApprovalMode, init: boolean | RelaunchOpts = false): Promise<void> {
    const initial = init === true; // ACP switches in place: RelaunchOpts do not apply
    const native = nativeMode(this.#backend.profile, mode);
    if (!native) throw new RpcFailure('unsupported', `${this.#backend.id} has no ${mode} mode`);
    const modeOpt = this.#configOptions.find((o) => o.category === 'mode' && o.type !== 'boolean');
    if (this.#modes.length && !this.#modes.includes(native)) {
      if (initial) {
        this.#sink.item(
          'append',
          sys('warn', `This CLI did not offer mode "${native}"; it runs in its own default.`, 'mode'),
        );
        return;
      }
      throw new RpcFailure('unsupported', `this CLI version does not offer "${native}"`);
    }
    if (modeOpt) {
      if (modeOpt.currentValue === native) return;
      const res = await this.#peer.request<{ configOptions?: AcpConfigOption[] }>(
        'session/set_config_option',
        {
          sessionId: this.#sessionId(),
          configId: modeOpt.id,
          value: native,
        },
      );
      if (res?.configOptions) {
        this.#configOptions = res.configOptions;
        const actual = res.configOptions.find((o) => o.id === modeOpt.id)?.currentValue;
        if (typeof actual === 'string' && actual !== native)
          throw new RpcFailure('conflict', `The agent kept approval mode "${actual}".`);
      }
      return;
    }
    if (this.#modes.length || !initial) {
      await this.#peer.request('session/set_mode', { sessionId: this.#sessionId(), modeId: native });
    }
  }

  /** Report the CLI's model list and current model (session/new, config_option_update). */
  #readModel(setup: Pick<AcpSessionSetup, 'configOptions' | 'models'>) {
    const r = readModels(setup);
    if (!r.models.length) return;
    this.#modelVia = r.configId ? { configId: r.configId } : 'set_model';
    this.#model = r.current;
    this.#sink.info({ models: r.models, ...(r.current ? { model: r.current } : {}) });
  }

  /** Report the agent's effort levels and current one (session/new, config_option_update). */
  #readEffort(setup: Pick<AcpSessionSetup, 'configOptions'>) {
    const r = readEfforts(setup);
    if (!r) return;
    this.#effortConfigId = r.configId;
    this.#effort = r.current;
    this.#backend.noteEfforts({ efforts: r.efforts, ...(r.default ? { default: r.default } : {}) });
    this.#sink.info({ efforts: r.efforts, ...(r.current ? { effort: r.current } : {}) });
  }

  async setEffort(effort: string): Promise<void> {
    const configId = this.#effortConfigId;
    if (!configId) throw new RpcFailure('unsupported', 'this CLI does not offer an effort choice over ACP');
    const res = await this.#peer.request<{ configOptions?: AcpConfigOption[] }>('session/set_config_option', {
      sessionId: this.#sessionId(),
      configId,
      value: effort,
    });
    if (res?.configOptions) {
      this.#configOptions = res.configOptions;
      const actual = res.configOptions.find((o) => o.id === configId)?.currentValue;
      if (typeof actual === 'string' && actual !== effort)
        throw new RpcFailure('conflict', `The agent kept effort "${actual}".`);
    }
    this.#effort = effort;
    this.#sink.info({ effort });
  }

  async setModel(model: string): Promise<void> {
    const via = this.#modelVia;
    if (!via) throw new RpcFailure('unsupported', 'this CLI does not offer a model choice over ACP');
    if (via === 'set_model') {
      await this.#peer.request('session/set_model', { sessionId: this.#sessionId(), modelId: model });
    } else {
      const res = await this.#peer.request<{ configOptions?: AcpConfigOption[] }>(
        'session/set_config_option',
        {
          sessionId: this.#sessionId(),
          configId: via.configId,
          value: model,
        },
      );
      if (res?.configOptions) {
        this.#configOptions = res.configOptions;
        // Effort levels can differ per model (Kimi Highspeed: on/max only).
        this.#readEffort({ configOptions: res.configOptions });
      }
    }
    this.#model = model;
    this.#sink.info({ model });
  }
}
