import { MAX_PACK_BYTES, type ModGroup, type PackExportRequest, type PortableModPack } from '#shared';
import { request } from '../api';
import { downloadJson } from './downloadJson';

function post<T>(action: string, data: unknown) {
  return request<T>('/api/mod-packs/' + action, { method: 'POST', body: JSON.stringify(data) });
}

export function listPortableSettings() {
  return request<string[]>('/api/mod-packs/settings');
}

export async function downloadPack(input: PackExportRequest) {
  const pack = await post<PortableModPack>('export', input);
  downloadJson('pack-' + pack.name, pack);
}

export async function readPortablePack(file: Blob) {
  if (file.size > MAX_PACK_BYTES) throw new Error('Choose a pack of at most 8 MiB.');
  let value: unknown;
  try {
    value = JSON.parse((await file.text()).trim());
  } catch {
    throw new Error('Choose a valid RimWebSort mod pack JSON file.');
  }
  return post<PortableModPack>('preview', value);
}

export async function savePackProfile(pack: PortableModPack, settingsFiles: string[], groups: ModGroup[]) {
  await post('profile', { pack, settingsFiles, groups });
}
