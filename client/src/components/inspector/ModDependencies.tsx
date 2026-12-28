import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { makeSteamSearchUrl, makeSteamWebUrl } from '#shared';
import { subscribeWorkshopIds } from '../../services/steam';
import type { InspectorPaneProps } from '../InspectorPane';
import type { ModRecord } from '../../types';

type Props = Pick<InspectorPaneProps, 'inspectedId' | 'activeSet' | 'diagnostics' | 'catalogById' | 'onToast' | 'onInspect' | 'onEnableMods' | 'onRefresh'> & { mod: ModRecord };

export function ModDependencies({ mod, inspectedId, activeSet, diagnostics, catalogById, onToast, onInspect, onEnableMods, onRefresh }: Props) {
  const dependents = diagnostics?.dependentsByMod[inspectedId] || [];
  const [subscribing, setSubscribing] = useState(false);
  return (
    <div className="space-y-3 text-xs">
      <div>
        <h4 className="font-semibold mb-1.5">Required Mods ({mod.dependencies.length})</h4>
        {mod.dependencies.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No required dependencies declared.</p>
        ) : (
          <div className="space-y-1.5">
            {mod.dependencies.map((dep) => {
              const installed = catalogById[dep.packageIdLower];
              const depActive = activeSet.has(dep.packageIdLower);
              const missingInfo = diagnostics?.missingDeps.find(
                (m) => m.packageIdLower === dep.packageIdLower
              );
              const wsUrl =
                dep.steamWorkshopUrl ||
                missingInfo?.steamWebUrl ||
                (installed?.workshopId
                  ? makeSteamWebUrl(installed.workshopId)
                  : undefined);
              const searchUrl =
                missingInfo?.searchUrl ||
                makeSteamSearchUrl(dep.displayName || dep.packageId);

              return (
                <div
                  key={dep.packageIdLower}
                  className="rounded border p-2 flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0">
                    <button
                      onClick={() => onInspect(dep.packageIdLower)}
                      className="font-medium hover:underline text-left truncate block cursor-pointer"
                    >
                      {installed?.name || dep.displayName || dep.packageId}
                    </button>
                    <div className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                      {dep.packageId}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {depActive ? (
                      <span
                        className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                        style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                      >
                        Active
                      </span>
                    ) : installed ? (
                      <button
                        onClick={() => onEnableMods([dep.packageIdLower])}
                        className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        Enable
                      </button>
                    ) : (
                      <div className="flex items-center gap-1">
                        {(dep.workshopId || missingInfo?.workshopId) && (
                          <button
                            disabled={subscribing}
                            onClick={async () => {
                              setSubscribing(true);
                              const wsId = (dep.workshopId || missingInfo?.workshopId)!;
                              try {
                                await subscribeWorkshopIds([wsId]);
                                onToast('success', `Subscribed to ${dep.displayName || dep.packageId} in Steam`);
                                await onRefresh();
                              } catch (err) {
                                onToast('error', (err as Error).message);
                              } finally {
                                setSubscribing(false);
                              }
                            }}
                            className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                            title="Subscribe directly in Steam client"
                          >
                            Subscribe
                          </button>
                        )}
                        <a
                          href={wsUrl || searchUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                        >
                          <ExternalLink className="w-3 h-3" />
                          {wsUrl ? 'Workshop' : 'Search'}
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <h4 className="font-semibold mb-1.5">Required By ({dependents.length})</h4>
        {dependents.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No active mods depend on this mod.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {dependents.map((dId) => (
              <button
                key={dId}
                onClick={() => onInspect(dId)}
                className="px-2 py-1 rounded text-[11px] border cursor-pointer hover:brightness-110"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {catalogById[dId]?.name || dId}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
