import { MAX_WORKSHOP_IDS } from '#shared';
import { api, ApiError } from '../api';

export async function subscribeWorkshopIds(ids: string[]): Promise<void> {
  const unique = [...new Set(ids)];
  let confirmed = 0;
  let failure: string | undefined;
  for (let i = 0; i < unique.length; i += MAX_WORKSHOP_IDS) {
    const workshopIds = unique.slice(i, i + MAX_WORKSHOP_IDS);
    try {
      await api.steamUgc({ action: 'subscribe', workshopIds });
      confirmed += workshopIds.length;
    } catch (error) {
      failure = (error as Error).message;
      // Per-item failures don't prevent later batches. Stop if Steam is unavailable.
      if (!(error instanceof ApiError) || !error.results.length) break;
      confirmed += error.results.filter(r => r.ok && !r.failed && !r.timedOut).length;
    }
  }
  if (failure) throw new Error(`Steam confirmed ${confirmed}/${unique.length} subscriptions. ${failure}`);
}
