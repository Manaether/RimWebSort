export const TEXTURE_ACTIONS = ['optimize', 'rebuild', 'restore'] as const;
export type TextureAction = typeof TEXTURE_ACTIONS[number];

export const TEXTURE_FORMATS = ['BC1', 'BC7'] as const;
export const TEXTURE_ALPHA_FORMATS = ['BC7', 'BC3'] as const;
export const TEXTURE_LIMITS = [0, 512, 1024, 2048, 4096] as const;

export interface TextureOptions {
  format: typeof TEXTURE_FORMATS[number];
  alphaFormat: typeof TEXTURE_ALPHA_FORMATS[number];
  quality: number;
  mipmaps: boolean;
  maxSize: typeof TEXTURE_LIMITS[number];
}

export const TEXTURE_PRESETS = {
  Quality: { format: 'BC7', alphaFormat: 'BC7', quality: 7, mipmaps: true, maxSize: 0 },
  Balanced: { format: 'BC1', alphaFormat: 'BC7', quality: 6, mipmaps: true, maxSize: 0 },
  Performance: { format: 'BC1', alphaFormat: 'BC3', quality: 3, mipmaps: true, maxSize: 0 },
} satisfies Record<string, TextureOptions>;
export const DEFAULT_TEXTURE_OPTIONS: TextureOptions = TEXTURE_PRESETS.Balanced;

export function sameTextureOptions(a: TextureOptions, b: TextureOptions) {
  return a.format === b.format && a.alphaFormat === b.alphaFormat && a.quality === b.quality
    && a.mipmaps === b.mipmaps && a.maxSize === b.maxSize;
}

export function textureEncoderArgs(options: TextureOptions) {
  // -fs pads to a multiple of four before scaling. Avoid enlarging small images under a cap.
  return ['-f', options.format, '-af', options.alphaFormat, '-q', String(options.quality), '-vf',
    ...(options.mipmaps ? [] : ['-nm']), ...(options.maxSize ? ['-ms', String(options.maxSize)] : ['-fs'])];
}

export interface TextureScan {
  modKey: string;
  pending: number;
  existing: number;
  managed: number;
  stale: number;
  missing: number;
  protected: number;
  sourceBytes: number;
  encodedBytes: number;
  unknown: number;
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

export interface StorageRow {
  modKey: string;
  name: string;
  source: 'local' | 'workshop' | 'archive';
  frozenAt?: string;
  textures: number;
  assemblies: number;
  generated: number;
  other: number;
  /** Subset of the file categories above, counting only subsequent copies. */
  duplicates: number;
}

export interface StorageReport {
  mods: StorageRow[];
  skipped: number;
}
