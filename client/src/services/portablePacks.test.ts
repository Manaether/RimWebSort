import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { MAX_PACK_BYTES, PORTABLE_PACK_FORMAT } from '#shared';
import { readPortablePack } from './portablePacks';

beforeEach(() => {
  vi.stubGlobal('location', new URL('http://127.0.0.1:4173/'));
  vi.stubGlobal('sessionStorage', { getItem: () => 'fixture' });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('sends file and pasted JSON through the same preview endpoint without applying changes', async () => {
  const pack = { format: PORTABLE_PACK_FORMAT, name: 'Colony' };
  const fetch = vi.fn(async () => Response.json(pack));
  vi.stubGlobal('fetch', fetch);
  const text = JSON.stringify(pack);
  for (const input of [new File([text], 'colony.json'), new Blob(['  ', text, '\n'])]) {
    expect(await readPortablePack(input)).toEqual(pack);
  }
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledWith('/api/mod-packs/preview', expect.objectContaining({ method: 'POST', body: text }));
});

it('stops invalid or oversized JSON before a network request', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(readPortablePack(new Blob(['{']))).rejects.toThrow('valid');
  await expect(readPortablePack(new Blob([new Uint8Array(MAX_PACK_BYTES + 1)]))).rejects.toThrow('8 MiB');
  expect(fetch).not.toHaveBeenCalled();
});
