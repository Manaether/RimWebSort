export const TEXTURE_ACTIONS = ['optimize', 'restore'] as const;
export type TextureAction = typeof TEXTURE_ACTIONS[number];

export interface TextureScan {
  modKey: string;
  pending: number;
  existing: number;
  managed: number;
  error?: string;
}

export interface TextureProgress {
  action: TextureAction;
  total: number;
  completed: number;
  current: string;
  changed: number;
  skipped: number;
  errors: string[];
  running: boolean;
  cancelled: boolean;
}

export interface TextureOverview {
  installed: boolean;
  mods: TextureScan[];
}
