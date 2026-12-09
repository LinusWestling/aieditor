/**
 * The small contract between remote access (W5) and the isolated dev-server preview proxy (W6),
 * so neither imports the other's module (ARCHITECTURE §4.6).
 *
 * - W6 reports the preview proxy's loopback port with `setPreviewPort`.
 * - W5 exposes that port on a separate remote origin (second `tailscale serve` port or a second
 *   Cloudflare hostname) and publishes it with `setPreviewOrigin`. W6 builds phone preview URLs from it.
 */
export class RemoteLink {
  #previewPort: number | null = null;
  #previewOrigin: string | null = null;
  #portListeners = new Set<(port: number | null) => void>();

  get previewPort(): number | null {
    return this.#previewPort;
  }

  /** Remote preview origin (e.g. https://host.ts.net:8443), or null while remote access is off. */
  get previewOrigin(): string | null {
    return this.#previewOrigin;
  }

  setPreviewPort(port: number | null): void {
    if (port === this.#previewPort) return;
    this.#previewPort = port;
    for (const l of this.#portListeners) l(port);
  }

  onPreviewPort(cb: (port: number | null) => void): () => void {
    this.#portListeners.add(cb);
    return () => this.#portListeners.delete(cb);
  }

  setPreviewOrigin(origin: string | null): void {
    this.#previewOrigin = origin;
  }
}
