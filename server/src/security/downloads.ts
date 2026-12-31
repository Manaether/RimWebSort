import { DEFAULT_MPCOMPAT_REPO, DEFAULT_MPCOMPAT_BRANCH, type InstallReview } from '#shared';
import { history } from './history.js';
import { sha256 } from './filesystem.js';
import { secret } from './http.js';

export function sourceTrust(dataDir: string, repo: string, branch: string) {
  const name = repo.toLowerCase();
  const choice = history(dataDir).load().sources[name];
  if (choice) return choice;
  return name === DEFAULT_MPCOMPAT_REPO.toLowerCase() && branch === DEFAULT_MPCOMPAT_BRANCH
    ? 'built-in' as const : 'unverified' as const;
}

export async function download(url: string, fetchFn: typeof fetch, limit: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(20000);
  const res = await fetchFn(url, { headers: { 'User-Agent': 'RimWebSort' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout, redirect: 'error' });
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > limit) {
    await res.body?.cancel();
    throw new Error('Download refused or too large (HTTP ' + res.status + ').');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > limit) throw new Error('Download exceeds the size limit.');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

// A PE header indicates a possible executable. The CLR directory is a hint, never a trust decision.
export function classify(name: string, bytes: Buffer): InstallReview['files'][number]['kind'] {
  const mz = bytes[0] === 77 && bytes[1] === 90;
  if (!/\.dll$/i.test(name)) {
    if (mz) throw new Error('Unexpected executable content.');
    return 'data';
  }
  if (!mz || bytes.length < 64) return 'unknown';
  const pe = bytes.readUInt32LE(60);
  if (pe + 26 > bytes.length || bytes.readUInt32LE(pe) !== 0x4550) return 'unknown';
  const magic = bytes.readUInt16LE(pe + 24);
  if (magic !== 0x10b && magic !== 0x20b) return 'unknown';
  const clr = pe + 24 + (magic === 0x10b ? 96 : 112) + 14 * 8;
  if (clr + 8 > bytes.length) return 'unknown';
  return bytes.readUInt32LE(clr) && bytes.readUInt32LE(clr + 4) ? 'managed' : 'native';
}

export class Reviews {
  private entries = new Map<string, { expires: number; hashes: Set<string> }>();
  issue(reviews: InstallReview[]) {
    const id = secret();
    if (this.entries.size >= 32) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(id, { expires: Date.now() + 300000, hashes: new Set(reviews.map(r => sha256(JSON.stringify(r)))) });
    return id;
  }
  consume(id: string) {
    const record = this.entries.get(id);
    this.entries.delete(id);
    if (!record || record.expires <= Date.now()) throw new Error('Review these files again before installing.');
    return (review: InstallReview) => {
      if (record.expires <= Date.now() || !record.hashes.delete(sha256(JSON.stringify(review))))
        throw new Error('The review expired or the installation changed. Review again.');
      return 'apply' as const;
    };
  }
}
