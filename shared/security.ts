export interface SecurityOverview {
  retention: number;
  events: { at: string; event: string }[];
  repositories: { repo: string; branch: string; trust: 'built-in' | 'trusted' | 'unverified' | 'blocked' }[];
}
export interface DllScan {
  hashes: Record<string, string>;
  changes: { name: string; status: 'new' | 'changed' | 'removed' }[];
  baseline: boolean;
  digest: string;
}

export function compareHashes(local: string[], other: string[]) {
  const count = new Map<string, number>();
  for (const hash of local) count.set(hash, (count.get(hash) ?? 0) + 1);
  const missing = other.filter(hash => {
    if (!count.get(hash)) return true;
    count.set(hash, count.get(hash)! - 1);
    return false;
  });
  const extra = Array.from(count).flatMap(([hash, n]) => Array<string>(n).fill(hash));
  return { missing, extra };
}
