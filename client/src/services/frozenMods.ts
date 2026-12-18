import type { FrozenComparison, LaunchCheck, FrozenRevision, FrozenSwitch } from '#shared';
import { request } from '../api';

export function checkLaunch(activeIds: string[]) {
  return request<LaunchCheck>('/api/actions/launch-check', {
    method: 'POST', body: JSON.stringify({ activeIds }),
  });
}

export function compareFrozenCopy({ workshopId, frozenAt }: FrozenRevision, signal: AbortSignal) {
  return request<FrozenComparison>('/api/actions/frozen-compare', {
    method: 'POST', body: JSON.stringify({ workshopId, frozenAt }), signal,
  });
}

export function switchFrozenCopy(change: FrozenSwitch) {
  return request<{ ok: boolean }>('/api/actions/frozen-switch', {
    method: 'POST', body: JSON.stringify(change),
  });
}
