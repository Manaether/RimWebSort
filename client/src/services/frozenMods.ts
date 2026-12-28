import type { FrozenComparison, LaunchCheck, FrozenRevision, FrozenSwitch } from '#shared';
import { foreground, request } from '../api';

export function checkLaunch(activeIds: string[]) {
  return request<LaunchCheck>('/api/actions/launch-check', {
    method: 'POST', body: JSON.stringify({ activeIds }),
  });
}

export function compareFrozenCopy({ workshopId, frozenAt }: FrozenRevision, signal: AbortSignal) {
  return foreground<FrozenComparison>('Comparing frozen copy…', '/api/actions/frozen-compare', {
    method: 'POST', body: JSON.stringify({ workshopId, frozenAt }), signal,
  });
}

export function switchFrozenCopy(change: FrozenSwitch) {
  return foreground<{ ok: boolean }>('Switching mod copies…', '/api/actions/frozen-switch', {
    method: 'POST', body: JSON.stringify(change),
  });
}
