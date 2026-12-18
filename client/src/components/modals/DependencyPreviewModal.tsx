import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  PackageCheck,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { subscribeWorkshopIds } from '../../services/steam';
import type { ModRecord } from '../../types';
import type {
  SmartActivationPlan,
  SmartDeactivationPlan,
} from '../../utils/smartDependencies';
import { ModalShell } from './ModalShell';

interface BaseProps {
  catalogById: Record<string, ModRecord>;
  onClose: () => void;
}

interface ActivateProps extends BaseProps {
  mode: 'activate';
  activationPlan: SmartActivationPlan;
  onConfirmActivate: (acceptedRequirementIds: string[]) => void;
  onRefresh?: () => Promise<void>;
  onToast?: (kind: 'success' | 'error' | 'info', text: string) => void;
}

interface DeactivateProps extends BaseProps {
  mode: 'deactivate';
  deactivationPlan: SmartDeactivationPlan;
  onConfirmDeactivate: (extraRemoveIds: string[]) => void;
}

export type DependencyPreviewModalProps = ActivateProps | DeactivateProps;

export const DependencyPreviewModal: React.FC<DependencyPreviewModalProps> = (
  props
) => {
  if (props.mode === 'activate') {
    return <ActivateDependencyModal {...props} />;
  }
  return <DeactivateDependencyModal {...props} />;
};

const ActivateDependencyModal: React.FC<ActivateProps> = ({
  catalogById,
  activationPlan,
  onConfirmActivate,
  onRefresh,
  onToast,
  onClose,
}) => {
  const [selectedReqIds, setSelectedReqIds] = useState<Set<string>>(
    () =>
      new Set(
        activationPlan.inactiveRequirements.map((req) => req.packageIdLower)
      )
  );
  const [subscribingId, setSubscribingId] = useState<string | null>(null);

  const requestedNames = useMemo(
    () =>
      activationPlan.requestedIds
        .map((id) => catalogById[id]?.name || id)
        .join(', '),
    [activationPlan.requestedIds, catalogById]
  );

  const missingWorkshopIds = useMemo(
    () =>
      [
        ...new Set(
          activationPlan.missingRequirements.flatMap((req) =>
            req.workshopId ? [req.workshopId] : []
          )
        ),
      ],
    [activationPlan.missingRequirements]
  );

  const toggleRequirement = (idLower: string) => {
    setSelectedReqIds((prev) => {
      const next = new Set(prev);
      if (next.has(idLower)) next.delete(idLower);
      else next.add(idLower);
      return next;
    });
  };

  const handleSubscribe = async (wsIds: string[], label: string) => {
    setSubscribingId(label);
    try {
      await subscribeWorkshopIds(wsIds);
      await onRefresh?.();
      onToast?.(
        'success',
        `Subscribed to ${wsIds.length} mod(s) via Steam (Steam will download shortly)`
      );
    } catch (err) {
      if (wsIds.length > 1) await onRefresh?.();
      onToast?.('error', (err as Error).message);
    } finally {
      setSubscribingId(null);
    }
  };

  const hasInactive = activationPlan.inactiveRequirements.length > 0;
  const hasMissing = activationPlan.missingRequirements.length > 0;

  return (
    <ModalShell
      title="Smart Dependency Check"
      subtitle={`Activating ${requestedNames || `${activationPlan.requestedIds.length} mod(s)`}`}
      maxWidth="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Cancel
          </button>
          {hasInactive && selectedReqIds.size > 0 && (
            <button
              type="button"
              onClick={() => {
                onConfirmActivate([]);
                onClose();
              }}
              className="px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              Activate Requested Only
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onConfirmActivate([...selectedReqIds]);
              onClose();
            }}
            className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer btn-transition"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            {selectedReqIds.size > 0
              ? `Enable with Selected Deps (${activationPlan.requestedIds.length + selectedReqIds.size})`
              : hasMissing
                ? 'Activate Anyway'
                : 'Activate Requested Only'}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {hasInactive && (
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold">
                <PackageCheck
                  className="w-4 h-4"
                  style={{ color: 'var(--accent)' }}
                />
                <span>
                  Installed Inactive Requirements (
                  {activationPlan.inactiveRequirements.length})
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedReqIds(
                      new Set(
                        activationPlan.inactiveRequirements.map(
                          (r) => r.packageIdLower
                        )
                      )
                    )
                  }
                  className="cursor-pointer hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedReqIds(new Set())}
                  className="cursor-pointer hover:underline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  None
                </button>
              </div>
            </div>

            <div className="space-y-1 max-h-52 overflow-y-auto">
              {activationPlan.inactiveRequirements.map((req) => {
                const checked = selectedReqIds.has(req.packageIdLower);
                const reqByNames = req.requiredBy
                  .map((id) => catalogById[id]?.name || id)
                  .join(', ');
                return (
                  <label
                    key={req.packageIdLower}
                    className="flex items-start gap-2 p-2 rounded-md border cursor-pointer"
                    style={{
                      backgroundColor: checked
                        ? 'var(--bg-selected)'
                        : 'var(--bg-elevated)',
                      borderColor: checked
                        ? 'var(--accent)'
                        : 'var(--border-subtle)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleRequirement(req.packageIdLower)}
                      className="sr-only"
                    />
                    <span
                      className="mt-0.5 shrink-0"
                      style={{
                        color: checked
                          ? 'var(--accent)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold">{req.name}</span>
                        <span
                          className="px-1.5 py-0.2 rounded text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {req.depth === 1 ? 'Direct' : `Depth ${req.depth}`}
                        </span>
                      </div>
                      <div
                        className="text-[11px] font-mono truncate"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {req.packageId}
                      </div>
                      <div
                        className="text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Required by: {reqByNames}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>
        )}

        {hasMissing && (
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle
                  className="w-4 h-4"
                  style={{ color: 'var(--warning)' }}
                />
                <span>
                  Missing Requirements Not Installed (
                  {activationPlan.missingRequirements.length})
                </span>
              </div>
              {missingWorkshopIds.length > 0 && (
                <button
                  type="button"
                  disabled={subscribingId !== null}
                  onClick={() => void handleSubscribe(missingWorkshopIds, 'ALL')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                  }}
                >
                  <Download className="w-3 h-3" />
                  {subscribingId === 'ALL'
                    ? 'Subscribing...'
                    : `Subscribe All (${missingWorkshopIds.length})`}
                </button>
              )}
            </div>

            <div className="space-y-1.5 max-h-52 overflow-y-auto">
              {activationPlan.missingRequirements.map((req) => {
                const reqByNames = req.requiredBy
                  .map((id) => catalogById[id]?.name || id)
                  .join(', ');
                return (
                  <div
                    key={req.packageIdLower}
                    className="rounded-md border p-2.5 flex items-center justify-between gap-2"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold">{req.displayName}</span>
                        <span
                          className="px-1.5 py-0.2 rounded text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {req.depth === 1 ? 'Direct' : `Depth ${req.depth}`}
                        </span>
                      </div>
                      <div
                        className="text-[11px] font-mono truncate"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {req.packageId}
                      </div>
                      <div
                        className="text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Required by: {reqByNames}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {req.workshopId && (
                        <button
                          type="button"
                          disabled={subscribingId !== null}
                          onClick={() =>
                            void handleSubscribe(
                              [req.workshopId!],
                              req.workshopId!
                            )
                          }
                          className="px-2 py-1 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--accent)',
                            color: 'var(--accent-fg)',
                          }}
                        >
                          {subscribingId === req.workshopId
                            ? 'Subscribing...'
                            : 'Subscribe'}
                        </button>
                      )}
                      <a
                        href={req.steamWebUrl || req.searchUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--info)',
                        }}
                      >
                        <ExternalLink className="w-3 h-3" />
                        {req.steamWebUrl ? 'Workshop' : 'Search'}
                      </a>
                      {req.steamClientUrl && (
                        <a
                          href={req.steamClientUrl}
                          className="px-2 py-1 rounded text-[11px] border"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          Steam
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </ModalShell>
  );
};

const DeactivateDependencyModal: React.FC<DeactivateProps> = ({
  catalogById,
  deactivationPlan,
  onConfirmDeactivate,
  onClose,
}) => {
  const [selectedOrphans, setSelectedOrphans] = useState<Set<string>>(
    () =>
      new Set(
        deactivationPlan.orphanedDependencies.map((o) => o.packageIdLower)
      )
  );
  const [showProtected, setShowProtected] = useState(false);

  const targetNames = useMemo(
    () =>
      deactivationPlan.targetIds
        .map((id) => catalogById[id]?.name || id)
        .join(', '),
    [deactivationPlan.targetIds, catalogById]
  );

  const toggleOrphan = (idLower: string) => {
    setSelectedOrphans((prev) => {
      const next = new Set(prev);
      if (next.has(idLower)) next.delete(idLower);
      else next.add(idLower);
      return next;
    });
  };

  const hasDependents = deactivationPlan.activeDependents.length > 0;
  const hasOrphans = deactivationPlan.orphanedDependencies.length > 0;
  const protectedCount =
    deactivationPlan.protectedShared.length +
    deactivationPlan.protectedManual.length;

  return (
    <ModalShell
      title="Smart Deactivation Preview"
      subtitle={`Deactivating ${targetNames || `${deactivationPlan.targetIds.length} mod(s)`}`}
      maxWidth="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs border cursor-pointer"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Cancel
          </button>
          {hasDependents ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onConfirmDeactivate([...selectedOrphans]);
                  onClose();
                }}
                className="px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--warning-bg)',
                  color: 'var(--warning)',
                }}
              >
                Disable Anyway (
                {deactivationPlan.targetIds.length + selectedOrphans.size})
              </button>
              <button
                type="button"
                onClick={() => {
                  onConfirmDeactivate([
                    ...selectedOrphans,
                    ...deactivationPlan.activeDependents,
                  ]);
                  onClose();
                }}
                className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  color: 'var(--danger)',
                }}
              >
                Disable With Dependents (
                {deactivationPlan.targetIds.length +
                  selectedOrphans.size +
                  deactivationPlan.activeDependents.length}
                )
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                onConfirmDeactivate([...selectedOrphans]);
                onClose();
              }}
              className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              Deactivate (
              {deactivationPlan.targetIds.length + selectedOrphans.size})
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {hasDependents && (
          <section
            className="rounded-md border p-3 space-y-2"
            style={{
              backgroundColor: 'var(--warning-bg)',
              borderColor: 'var(--warning)',
            }}
          >
            <div
              className="font-semibold flex items-center gap-1.5"
              style={{ color: 'var(--warning)' }}
            >
              <AlertTriangle className="w-4 h-4" />
              Active Mods Depend On Selection (
              {deactivationPlan.activeDependents.length})
            </div>
            <p style={{ color: 'var(--text-secondary)' }}>
              The following active mods require one or more mods you are
              deactivating:
            </p>
            <div
              className="max-h-36 overflow-y-auto rounded border p-2 space-y-1"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {deactivationPlan.activeDependents.map((id) => (
                <div key={id} className="font-medium">
                  {catalogById[id]?.name || id}{' '}
                  <span
                    className="font-mono text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    ({id})
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {hasOrphans && (
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                Suggested Unused Dependencies to Remove (
                {deactivationPlan.orphanedDependencies.length})
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedOrphans(
                      new Set(
                        deactivationPlan.orphanedDependencies.map(
                          (o) => o.packageIdLower
                        )
                      )
                    )
                  }
                  className="cursor-pointer hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrphans(new Set())}
                  className="cursor-pointer hover:underline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Keep all
                </button>
              </div>
            </div>

            <div className="space-y-1 max-h-48 overflow-y-auto">
              {deactivationPlan.orphanedDependencies.map((orphan) => {
                const checked = selectedOrphans.has(orphan.packageIdLower);
                const reqBy = orphan.requiredBy
                  .map((id) => catalogById[id]?.name || id)
                  .join(', ');
                return (
                  <label
                    key={orphan.packageIdLower}
                    className="flex items-start gap-2 p-2 rounded-md border cursor-pointer"
                    style={{
                      backgroundColor: checked
                        ? 'var(--bg-selected)'
                        : 'var(--bg-elevated)',
                      borderColor: checked
                        ? 'var(--accent)'
                        : 'var(--border-subtle)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleOrphan(orphan.packageIdLower)}
                      className="sr-only"
                    />
                    <span
                      className="mt-0.5 shrink-0"
                      style={{
                        color: checked
                          ? 'var(--accent)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{orphan.name}</div>
                      <div
                        className="text-[11px] font-mono truncate"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {orphan.packageId}
                      </div>
                      <div
                        className="text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Only required by: {reqBy}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>
        )}

        {protectedCount > 0 && (
          <section
            className="rounded-md border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => setShowProtected((prev) => !prev)}
              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ShieldCheck
                  className="w-3.5 h-3.5"
                  style={{ color: 'var(--success)' }}
                />
                Protected Dependencies Kept Active ({protectedCount})
              </span>
              {showProtected ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
            {showProtected && (
              <div
                className="px-3 pb-2.5 pt-1 border-t space-y-1.5 text-[11px]"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {deactivationPlan.protectedShared.map((item) => (
                  <div key={`shared-${item.packageIdLower}`}>
                    <span className="font-semibold">{item.name}</span> — shared
                    by{' '}
                    {item.requiredBy
                      .map((id) => catalogById[id]?.name || id)
                      .join(', ')}
                  </div>
                ))}
                {deactivationPlan.protectedManual.map((item) => (
                  <div key={`manual-${item.packageIdLower}`}>
                    <span className="font-semibold">{item.name}</span> —
                    manually enabled by you
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </ModalShell>
  );
};
