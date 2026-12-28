import React, { useMemo, useState } from 'react';
import { api } from '../../api';
import { useReport } from '../../hooks/useReport';
import type { ModRecord, MultiplayerManifest } from '../../types';
import { buildMultiplayerSyncPlan, parseMultiplayerManifest } from '../../utils/multiplayerSync';

export interface PlayerSyncProps {
  activeIds: string[];
  catalogById: Record<string, ModRecord>;
  onEnableMods: (ids: string[]) => void;
  onApplyOrder: (ids: string[]) => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function PlayerSyncPanel({
  visible,
  activeIds,
  catalogById,
  onEnableMods,
  onApplyOrder,
  onToast,
  onCopyWorkshopIds,
  copyingWorkshop,
}: PlayerSyncProps & {
  visible: boolean;
  onCopyWorkshopIds?: () => void;
  copyingWorkshop?: boolean;
}) {
  const {
    report: ownManifest, loading: ownManifestLoading, error: ownManifestError, reload: loadOwnManifest,
  } = useReport(visible ? api.getMultiplayerManifest : null, 'Refreshing multiplayer manifest…');
  const [partnerText, setPartnerText] = useState('');
  const [partnerError, setPartnerError] = useState<string | null>(null);
  const [partner, setPartner] = useState<MultiplayerManifest | null>(null);
  const syncPlan = useMemo(() => partner && buildMultiplayerSyncPlan({
    manifest: partner,
    ownManifest: ownManifest ?? undefined,
    ownActiveIds: activeIds,
    catalogById,
  }), [partner, ownManifest, activeIds, catalogById]);

  function runSyncCompare() {
    const parsed = parseMultiplayerManifest(partnerText);
    setPartnerError(parsed.error ?? null);
    setPartner(parsed.manifest ?? null);
  }

  if (!visible) return null;
  const comparedMods = syncPlan
    ? syncPlan.compatibilityDifferences + syncPlan.comparison.counts.confirmedVersionMatchCount
    : 0;
  return (
    <div className="space-y-3">
      <div
        className="rounded-md border p-3 space-y-2"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">Your saved manifest</span>
          <div className="flex flex-wrap gap-1.5">
            {onCopyWorkshopIds && (
              <button
                type="button"
                onClick={onCopyWorkshopIds}
                disabled={copyingWorkshop || activeIds.length === 0}
                className="px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer btn-transition disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                }}
              >
                {copyingWorkshop ? 'Copying…' : 'Copy Workshop IDs'}
              </button>
            )}
            <button
              type="button"
              onClick={loadOwnManifest}
              disabled={ownManifestLoading}
              className="px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer btn-transition"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
              }}
            >
              {ownManifestLoading ? 'Loading…' : 'Refresh'}
            </button>
            {ownManifest && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(JSON.stringify(ownManifest, null, 2))
                      .then(() => onToast('success', 'Manifest copied to clipboard.'))
                      .catch(() => onToast('error', 'Clipboard copy failed.'));
                  }}
                  className="px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer btn-transition"
                  style={{ backgroundColor: 'var(--info-bg)', color: 'var(--info)' }}
                >
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob(
                      [JSON.stringify(ownManifest, null, 2)],
                      { type: 'application/json' }
                    );
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'rimwebsort-manifest.json';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer btn-transition"
                  style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
                >
                  Download
                </button>
              </>
            )}
          </div>
        </div>
        {ownManifestError ? (
          <div className="text-[11px]" style={{ color: 'var(--danger)' }}>
            {ownManifestError}
          </div>
        ) : ownManifest ? (
          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {ownManifest.mods.length} active mod(s)
            {ownManifest.gameVersion ? ` · game ${ownManifest.gameVersion}` : ''}
            {ownManifest.settingsHash
              ? ` · settings hash ${ownManifest.settingsHash} (${ownManifest.settingsFileCount} file(s))`
              : ' · settings unavailable'}
          </div>
        ) : (
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {ownManifestLoading ? 'Loading saved configuration…' : 'No manifest loaded yet.'}
          </div>
        )}
      </div>

      <div
        className="rounded-md border p-3 space-y-2"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <span className="text-sm font-semibold">Partner manifest</span>
        <p className="text-[11px] text-[var(--text-secondary)]">
          Compare against your current draft. Save the draft before refreshing your manifest to share changes.
        </p>
        <textarea
          value={partnerText}
          onChange={(e) => {
            setPartnerText(e.target.value);
            setPartnerError(null);
            setPartner(null);
          }}
          rows={5}
          placeholder="Paste the partner's rimwebsort-manifest JSON here…"
          className="w-full p-2 rounded border outline-none font-mono text-[11px] resize-y"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={runSyncCompare}
            disabled={ownManifestLoading || !partnerText.trim()}
            className="px-3 py-1.5 rounded text-xs font-medium cursor-pointer btn-transition disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
          >
            Compare with partner
          </button>
          {partnerError && (
            <span className="text-[11px]" style={{ color: 'var(--danger)' }}>
              {partnerError}
            </span>
          )}
        </div>
      </div>

      {syncPlan && (
        <div
          className="rounded-md border p-3 space-y-2.5"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-semibold">
              Sync preview — {syncPlan.partner.playerLabel || 'Partner'}
            </span>
            <span
              className="px-1.5 py-0.5 rounded text-[10px]"
              style={{
                backgroundColor:
                  syncPlan.settingsComparison === 'match'
                    ? 'var(--success-bg)'
                    : syncPlan.settingsComparison === 'mismatch'
                      ? 'var(--warning-bg)'
                      : 'var(--bg-surface)',
                color:
                  syncPlan.settingsComparison === 'match'
                    ? 'var(--success)'
                    : syncPlan.settingsComparison === 'mismatch'
                      ? 'var(--warning)'
                      : 'var(--text-muted)',
              }}
            >
              Settings: {syncPlan.settingsComparison}
            </span>
            {syncPlan.gameVersionMismatch && (
              <span
                className="px-1.5 py-0.5 rounded text-[10px]"
                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
              >
                Game version mismatch
              </span>
            )}
          </div>

          <div
            className="text-[11px] tabular-nums"
            style={{ color: 'var(--text-secondary)' }}
          >
            {syncPlan.enableCandidates.length} to enable · {syncPlan.missingContent.length} missing ·{' '}
            {syncPlan.comparison.counts.removed} only on your side ·{' '}
            {syncPlan.comparison.counts.reordered} reordered ·{' '}
            {comparedMods > 0
              ? `Game support hints differ for ${syncPlan.compatibilityDifferences} of ${comparedMods} compared mods`
              : 'No shared game support hints to compare'}
            <p>These hints come from version folders or declared game support. Exact mod releases are unknown.</p>
          </div>

          {syncPlan.missingContent.length > 0 && (
            <div
              className="rounded p-2 text-[11px] space-y-1"
              style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
            >
              <div className="font-medium">
                Not in your mod library — ask the partner for these:
              </div>
              <div className="flex flex-wrap gap-1">
                {syncPlan.missingContent.map((mod) => (
                  <span
                    key={mod.id}
                    className="px-1.5 py-0.5 rounded bg-[rgba(0,0,0,0.15)] font-mono"
                  >
                    {mod.name}
                    {mod.workshopId ? ` (${mod.workshopId})` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {syncPlan.enableCandidates.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onEnableMods(syncPlan.enableCandidates.map((mod) => mod.id));
                  onToast(
                    'success',
                    `Enabled ${syncPlan.enableCandidates.length} mod(s) from partner list.`
                  );
                }}
                className="px-3 py-1.5 rounded text-xs font-medium cursor-pointer btn-transition"
                style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
              >
                Enable {syncPlan.enableCandidates.length} mod(s)
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onApplyOrder(syncPlan.orderToApply);
                onToast('success', 'Applied partner load order.');
              }}
              className="px-3 py-1.5 rounded text-xs font-medium cursor-pointer btn-transition"
              style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
            >
              {syncPlan.enableCandidates.length ? 'Enable and apply partner order' : 'Apply partner order'}
            </button>
          </div>

          {syncPlan.comparison.reordered.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Position changes (partner order applied to shared mods):
              </div>
              <div className="max-h-40 overflow-y-auto space-y-0.5">
                {syncPlan.comparison.reordered.slice(0, 20).map((item) => (
                  <div key={item.id} className="text-[11px] flex items-center gap-1.5">
                    <span>{item.name}</span>
                    <span className="font-mono" style={{ color: 'var(--text-muted)' }}>
                      #{item.baseIndex + 1} → #{item.targetIndex + 1}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
