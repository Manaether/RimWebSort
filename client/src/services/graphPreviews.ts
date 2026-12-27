import { localFetch } from './session';
import { api } from '../api';

// The catalog serves original previews. Keep only a small, centre-cropped
// thumbnail in the graph and never decode a whole tier at once.
async function thumbnail(modKey: string): Promise<string> {
  const img = new Image();
  img.decoding = 'async';
  const response = await localFetch(api.previewUrl(modKey));
  if (!response.ok) throw new Error('No preview');
  const url = URL.createObjectURL(await response.blob());
  try { img.src = url; await img.decode(); }
  finally { URL.revokeObjectURL(url); }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 112;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2,
    side, side, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.85);
}

type Listener = (url: string) => void;

/** One instance per graph response. Drop queued jobs when nodes leave view. */
export function createPreviewQueue(load = thumbnail) {
  const cache = new Map<string, string>();
  const pending = new Map<string, Set<Listener>>();
  const waiting = new Set<string>();
  let active = 0;
  let resume: ReturnType<typeof setTimeout> | undefined;

  function pump() {
    if (resume !== undefined) return;
    while (active < 3 && waiting.size) {
      const key = waiting.values().next().value!;
      waiting.delete(key);
      active++;
      load(key).catch(() => '').then(url => {
        if (cache.size >= 256) cache.delete(cache.keys().next().value!);
        cache.set(key, url);
        if (url) pending.get(key)?.forEach(listener => listener(url));
        pending.delete(key);
        active--;
        pump();
      });
    }
  }

  function request(key: string, listener: Listener) {
    const cached = cache.get(key);
    if (cached !== undefined) {
      if (cached) listener(cached);
      return;
    }
    const listeners = pending.get(key) ?? new Set<Listener>();
    listeners.add(listener);
    if (!pending.has(key)) {
      pending.set(key, listeners);
      waiting.add(key);
      pump();
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size && waiting.delete(key)) pending.delete(key);
    };
  }

  function defer() {
    clearTimeout(resume);
    resume = setTimeout(() => {
      resume = undefined;
      pump();
    }, 160);
  }

  return { request, defer };
}
