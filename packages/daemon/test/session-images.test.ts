import { readFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Signer } from '../src/core/signing.ts';
import {
  createImagesRoute,
  removeImages,
  saveImages,
  signedImageUrl,
} from '../src/modules/sessions/images.ts';
import { tempDir } from './support/tmp.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
);

describe('session images', () => {
  const signer = new Signer();
  let dir: string;
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    dir = await tempDir();
    const route = createImagesRoute(signer, dir);
    server = http.createServer((req, res) => {
      void route(req, res).then((done) => done || res.writeHead(404).end());
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it('saves to the data dir, serves via a signed URL and rejects tampering', async () => {
    const { refs, files } = await saveImages(dir, 's1', [
      { mimeType: 'image/png', data: PNG.toString('base64') },
    ]);
    expect(refs).toHaveLength(1);
    expect(refs[0]?.id).toMatch(/^[\w-]+\.png$/);
    expect(refs[0]?.name).toMatch(/^image-\d{8}-\d{6}-1\.png$/);
    expect(files[0]?.path).toBe(path.join(dir, 'session-images', 's1', refs[0]?.id as string));
    expect(await readFile(files[0]?.path as string)).toEqual(PNG);

    const { url } = signedImageUrl(signer, 's1', refs[0]?.id as string);
    const ok = await fetch(base + url);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await ok.arrayBuffer())).toEqual(PNG);

    expect((await fetch(`${base}${url}x`)).status).toBe(403);
    expect((await fetch(base + url.split('?')[0])).status).toBe(403);
    // A link for another session cannot reach this session's file.
    const other = signedImageUrl(signer, 's2', refs[0]?.id as string).url;
    expect((await fetch(base + other)).status).toBe(404);
    expect(() => signedImageUrl(signer, 's1', '../x.png')).toThrow();

    await removeImages(dir, 's1');
    expect((await fetch(base + url)).status).toBe(404);
  });
});
