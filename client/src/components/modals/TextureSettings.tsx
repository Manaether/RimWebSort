import {
  TEXTURE_ALPHA_FORMATS, TEXTURE_FORMATS, TEXTURE_LIMITS, TEXTURE_PRESETS,
  type TextureOptions,
} from '#shared';

export type TexturePreset = keyof typeof TEXTURE_PRESETS | 'Custom';

const select = 'ml-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1';
const presets: TexturePreset[] = [...Object.keys(TEXTURE_PRESETS) as (keyof typeof TEXTURE_PRESETS)[], 'Custom'];

interface Props {
  preset: TexturePreset;
  options: TextureOptions;
  onChange: (preset: TexturePreset, options: TextureOptions) => void;
}

export function TextureSettings({ preset, options, onChange }: Props) {
  const { format, alphaFormat, quality, mipmaps, maxSize } = options;
  return (
    <div className="space-y-2 rounded-lg bg-[var(--bg-elevated)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <strong>Preset</strong>
        <div className="mr-auto flex flex-wrap gap-1">
          {presets.map(name => (
            <button key={name} type="button" className="tool-button" aria-pressed={preset === name}
              style={preset === name ? { background: 'var(--bg-selected)', color: 'var(--accent)' } : undefined}
              onClick={() => onChange(name, name === 'Custom' ? options : { ...TEXTURE_PRESETS[name], maxSize })}>
              {name}
            </button>
          ))}
        </div>
        <label>Longest side
          <select className={select} value={maxSize} onChange={event =>
            onChange(preset, { ...options, maxSize: Number(event.target.value) as TextureOptions['maxSize'] })}>
            {TEXTURE_LIMITS.map(limit => <option key={limit} value={limit}>{limit ? limit + ' px' : 'Original'}</option>)}
          </select>
        </label>
      </div>
      {preset === 'Custom' && (
        <div className="flex flex-wrap items-center gap-3">
          <label>Opaque
            <select className={select} value={format} onChange={event =>
              onChange(preset, { ...options, format: event.target.value as TextureOptions['format'] })}>
              {TEXTURE_FORMATS.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label>Alpha
            <select className={select} value={alphaFormat} onChange={event =>
              onChange(preset, { ...options, alphaFormat: event.target.value as TextureOptions['alphaFormat'] })}>
              {TEXTURE_ALPHA_FORMATS.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label>Encoder quality
            <select className={select} value={quality} onChange={event =>
              onChange(preset, { ...options, quality: Number(event.target.value) })}>
              {Array.from({ length: 8 }, (_, value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={mipmaps} onChange={event =>
              onChange(preset, { ...options, mipmaps: event.target.checked })} />
            Generate mipmaps
          </label>
        </div>
      )}
      <p className="text-[var(--text-secondary)]">
        todds · {format} opaque · {alphaFormat} alpha · Quality {quality}/7 · Mipmaps {mipmaps ? 'on' : 'off'} · Vertical flip ·{' '}
        {maxSize ? 'Downscale only, preserve aspect ratio' : 'Pad dimensions to multiples of 4'}
      </p>
    </div>
  );
}
