import React from 'react';
import type { ModRecord } from '../../types';

export function ModContents({ mod }: { mod: ModRecord }) {
  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap gap-1.5">
        <FootprintPill active={mod.contentFootprint.hasAssemblies} label={`DLLs (${mod.contentFootprint.assemblyCount})`} />
        <FootprintPill active={mod.contentFootprint.hasPatches} label="Patches" />
        <FootprintPill active={mod.contentFootprint.hasDefs} label="Defs" />
        <FootprintPill active={mod.contentFootprint.hasLanguages} label="Languages" />
      </div>
      {mod.contentFootprint.assemblyNames.length > 0 && (
        <div>
          <div className="font-semibold mb-1">Assemblies</div>
          <div className="font-mono text-[11px] space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
            {mod.contentFootprint.assemblyNames.map((a) => (
              <div key={a}>{a}</div>
            ))}
          </div>
        </div>
      )}
      <div>
        <div className="font-semibold mb-1">Version Subfolders</div>
        <div style={{ color: 'var(--text-secondary)' }}>
          {mod.versionFolders.length > 0 ? mod.versionFolders.join(', ') : 'Root folder only'}
        </div>
      </div>
      <div>
        <div className="font-semibold mb-1">Last Modified</div>
        <div style={{ color: 'var(--text-secondary)' }}>
          {new Date(mod.mtimeMs).toLocaleString()}
        </div>
      </div>
      <div>
        <div className="font-semibold mb-1">Disk Path</div>
        <div className="font-mono text-[11px] break-all" style={{ color: 'var(--text-muted)' }}>
          {mod.path}
        </div>
      </div>
      {mod.duplicatePaths && mod.duplicatePaths.length > 1 && (
        <div>
          <div className="font-semibold mb-1" style={{ color: 'var(--warning)' }}>
            Duplicate Locations
          </div>
          <div className="font-mono text-[11px] space-y-1 break-all" style={{ color: 'var(--text-secondary)' }}>
            {mod.duplicatePaths.map((p) => (
              <div key={p}>{p}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const FootprintPill: React.FC<{ active: boolean; label: string }> = ({ active, label }) => (
  <span
    className="px-2 py-0.5 rounded text-[11px] font-medium border"
    style={{
      backgroundColor: active ? 'var(--success-bg)' : 'var(--bg-elevated)',
      borderColor: 'var(--border-subtle)',
      color: active ? 'var(--success)' : 'var(--text-muted)',
    }}
  >
    {label}
  </span>
);
