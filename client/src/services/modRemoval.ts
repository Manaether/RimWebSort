import type { ModRemovalMode } from '#shared';
import { api } from '../api';
import type { ModRecord } from '../types';

export type RemovalAction = ModRemovalMode | 'both';

export async function removeMod(mod: ModRecord, action: RemovalAction) {
  if (mod.source === 'official') throw new Error('Cannot remove official packages');
  if (action !== 'delete') {
    if (mod.source !== 'workshop') throw new Error('Only Workshop items can be unsubscribed');
    await api.steamUgc({
      action: 'unsubscribe',
      workshopIds: [mod.folderName],
      deleteLocalFolder: action === 'both',
    });
  } else {
    await api.deleteMod({ source: mod.source, folderName: mod.folderName });
  }
  return {
    detail: action === 'delete' ? 'Folder deleted' : action === 'both' ? 'Unsubscribed & deleted' : 'Unsubscribed in Steam',
    disable: action !== 'unsubscribe' && (mod.duplicatePaths?.length ?? 0) <= 1,
  };
}
