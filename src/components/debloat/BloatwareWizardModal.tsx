import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronRight,
  RefreshCw,
  ShieldCheck,
  Sparkles
} from 'lucide-react'
import {
  IPC_CHANNELS,
  type PackageEntry,
  type PackagesProgressEvent,
  type UadSyncStatus
} from '@shared/types'
import { ipcInvoke, ipcSubscribe } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'

interface BloatwareWizardModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  deviceId: string | null
  isReady: boolean
}

type WizardStep = 'scan' | 'select' | 'snapshot' | 'apply'

export function BloatwareWizardModal({
  open,
  onOpenChange,
  deviceId,
  isReady
}: BloatwareWizardModalProps) {
  const queryClient = useQueryClient()
  const connectionGeneration = useDeviceStore(s => s.devices.find(d => d.id === deviceId)?.connectionGeneration)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const [step, setStep] = useState<WizardStep>('scan')
  const [selectedTiers, setSelectedTiers] = useState<{
    Recommended: boolean
    Advanced: boolean
    Expert: boolean
  }>({
    Recommended: true,
    Advanced: false,
    Expert: false
  })
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set())
  const [createSnapshot, setCreateSnapshot] = useState(true)
  const [snapshotName, setSnapshotName] = useState('')
  const [syncingUad, setSyncingUad] = useState(false)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<PackagesProgressEvent | null>(null)
  const [summary, setSummary] = useState<{ succeeded: number; failed: number; snapCreated: boolean } | null>(
    null
  )

  const uadQuery = useQuery({
    queryKey: ['uad-status'],
    queryFn: () => ipcInvoke<UadSyncStatus>(IPC_CHANNELS.UAD_STATUS),
    enabled: open
  })

  const packagesQuery = useQuery({
    queryKey: ['packages', deviceId, connectionGeneration],
    queryFn: () => ipcInvoke<PackageEntry[]>(IPC_CHANNELS.PACKAGES_LIST, deviceId!),
    enabled: Boolean(open && deviceId && isReady)
  })

  useEffect(() => {
    if (!open) return
    setStep('scan')
    setSelectedTiers({ Recommended: true, Advanced: false, Expert: false })
    setExcludedIds(new Set())
    setCreateSnapshot(true)
    setSnapshotName(`Pre-Debloat ${new Date().toLocaleTimeString()}`)
    setProgress(null)
    setSummary(null)
  }, [open, deviceId, connectionGeneration])

  useEffect(() => {
    if (!open) return
    const unsub = ipcSubscribe<PackagesProgressEvent>(IPC_CHANNELS.PACKAGES_PROGRESS, (evt) => {
      if (evt.deviceId === deviceId) setProgress(evt)
    })
    return () => unsub()
  }, [open, deviceId, connectionGeneration])

  const candidates = useMemo(() => {
    const all = packagesQuery.data ?? []
    return all.filter(
      (p) =>
        p.state === 'enabled' &&
        (p.removalTier === 'Recommended' ||
          p.removalTier === 'Advanced' ||
          p.removalTier === 'Expert')
    )
  }, [packagesQuery.data])

  const tierCounts = useMemo(() => {
    const counts = { Recommended: 0, Advanced: 0, Expert: 0 }
    for (const c of candidates) {
      if (c.removalTier === 'Recommended') counts.Recommended++
      else if (c.removalTier === 'Advanced') counts.Advanced++
      else if (c.removalTier === 'Expert') counts.Expert++
    }
    return counts
  }, [candidates])

  const visibleCandidates = useMemo(
    () =>
      candidates.filter((c) => {
        if (c.removalTier === 'Recommended') return selectedTiers.Recommended
        if (c.removalTier === 'Advanced') return selectedTiers.Advanced
        if (c.removalTier === 'Expert') return selectedTiers.Expert
        return false
      }),
    [candidates, selectedTiers]
  )

  const selectedPackageIds = useMemo(
    () => visibleCandidates.filter((c) => !excludedIds.has(c.packageId)).map((c) => c.packageId),
    [visibleCandidates, excludedIds]
  )

  const togglePackage = (pkgId: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev)
      if (next.has(pkgId)) next.delete(pkgId)
      else next.add(pkgId)
      return next
    })
  }

  const handleSyncUad = async () => {
    setSyncingUad(true)
    try {
      const res = await ipcInvoke<UadSyncStatus>(IPC_CHANNELS.UAD_SYNC)
      await queryClient.invalidateQueries({ queryKey: ['uad-status'] })
      await queryClient.invalidateQueries({ queryKey: ['packages', deviceId] })
      pushToast({
        title: 'UAD-ng Synced',
        description: `${res.totalPackages} definitions cached`,
        variant: 'success'
      })
    } catch (err) {
      pushToast({
        title: 'UAD-ng Sync Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setSyncingUad(false)
    }
  }

  const handleApply = async () => {
    if (!deviceId || selectedPackageIds.length === 0) return
    setStep('apply')
    setRunning(true)
    setProgress(null)
    setSummary(null)

    let snapCreated = false
    try {
      if (createSnapshot) {
        await ipcInvoke(IPC_CHANNELS.SNAPSHOT_CREATE, {
          deviceId,
          name: snapshotName.trim() || `Pre-Debloat ${new Date().toLocaleTimeString()}`
        })
        snapCreated = true
        await queryClient.invalidateQueries({ queryKey: ['snapshots'] })
      }

      const res = await ipcInvoke<{ succeeded: number; failed: number }>(
        IPC_CHANNELS.PACKAGES_BATCH,
        {
          connectionGeneration,
          deviceId,
          packageIds: selectedPackageIds,
          action: 'disable'
        }
      )

      await queryClient.invalidateQueries({ queryKey: ['packages', deviceId] })
      setSummary({ succeeded: res.succeeded, failed: res.failed, snapCreated })
      pushToast({
        title: 'Bloatware Disabled',
        description: `${res.succeeded} disabled, ${res.failed} failed`,
        variant: res.failed > 0 ? 'warning' : 'success'
      })
    } catch (err) {
      pushToast({
        title: 'Wizard Execution Error',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setRunning(false)
    }
  }

  const uadEmpty = (uadQuery.data?.totalPackages ?? 0) === 0

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Find & Disable Bloatware"
      description="Safely scan enabled packages against UAD-ng intelligence and disable bloatware reversibly."
      className="max-w-3xl"
    >
      <div className="space-y-4 text-xs">
        {/* Stepper */}
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          {(
            [
              { id: 'scan', label: '1. Scan' },
              { id: 'select', label: '2. Select Tier' },
              { id: 'snapshot', label: '3. Safety Snapshot' },
              { id: 'apply', label: '4. Apply' }
            ] as const
          ).map((s, idx) => (
            <div key={s.id} className="flex items-center gap-2">
              {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-300" />}
              <span
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                  step === s.id
                    ? 'bg-[#e83d50] text-white'
                    : 'text-slate-500'
                )}
              >
                {s.label}
              </span>
            </div>
          ))}
        </div>

        {/* Step 1: Scan */}
        {step === 'scan' && (
          <div className="space-y-4 py-2">
            {!isReady ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-800">
                Connect and authorize an Android device before scanning for bloatware.
              </div>
            ) : uadEmpty ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-6 text-center">
                <Sparkles className="mb-2 h-7 w-7 text-[#e83d50]" />
                <div className="text-sm font-semibold text-slate-900">UAD-ng Cache is Empty</div>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Sync the free Universal Android Debloater Next Generation catalog first to identify safe bloatware packages.
                </p>
                <Button
                  className="mt-4"
                  variant="primary"
                  disabled={syncingUad}
                  onClick={() => void handleSyncUad()}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingUad ? 'animate-spin' : ''}`} />
                  {syncingUad ? 'Syncing Catalog...' : 'Sync UAD-ng Catalog'}
                </Button>
              </div>
            ) : packagesQuery.isLoading ? (
              <div className="py-10 text-center text-slate-500">
                Scanning installed packages against {uadQuery.data?.totalPackages} UAD-ng definitions...
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
                    <div className="text-[11px] font-medium text-emerald-700">Recommended</div>
                    <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-900">
                      {tierCounts.Recommended}
                    </div>
                  </div>
                  <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3">
                    <div className="text-[11px] font-medium text-sky-700">Advanced</div>
                    <div className="mt-1 font-mono text-xl font-bold tabular-nums text-sky-900">
                      {tierCounts.Advanced}
                    </div>
                  </div>
                  <div className="rounded-lg border border-orange-200 bg-orange-50/60 p-3">
                    <div className="text-[11px] font-medium text-orange-700">Expert</div>
                    <div className="mt-1 font-mono text-xl font-bold tabular-nums text-orange-900">
                      {tierCounts.Expert}
                    </div>
                  </div>
                </div>
                <div className="flex justify-end pt-2">
                  <Button
                    variant="primary"
                    disabled={candidates.length === 0}
                    onClick={() => setStep('select')}
                  >
                    Review {candidates.length} Detected Packages
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 2: Select Tier & Packages */}
        {step === 'select' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTiers.Recommended}
                  onChange={(e) =>
                    setSelectedTiers((s) => ({ ...s, Recommended: e.target.checked }))
                  }
                  className="accent-[#e83d50]"
                />
                <Badge tone="emerald">Recommended ({tierCounts.Recommended})</Badge>
              </label>

              <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTiers.Advanced}
                  onChange={(e) =>
                    setSelectedTiers((s) => ({ ...s, Advanced: e.target.checked }))
                  }
                  className="accent-sky-600"
                />
                <Badge tone="cyan">Advanced ({tierCounts.Advanced})</Badge>
              </label>

              <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTiers.Expert}
                  onChange={(e) =>
                    setSelectedTiers((s) => ({ ...s, Expert: e.target.checked }))
                  }
                  className="accent-orange-600"
                />
                <Badge tone="orange">Expert ({tierCounts.Expert})</Badge>
              </label>

              <span className="ml-auto font-mono text-[11px] font-semibold text-slate-600">
                {selectedPackageIds.length} selected
              </span>
            </div>

            {selectedTiers.Expert && tierCounts.Expert > 0 && (
              <div className="flex items-center gap-2 rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-[11px] text-orange-800">
                <AlertTriangle className="h-4 w-4 shrink-0 text-orange-500" />
                <span>
                  <strong>Expert tier selected:</strong> disabling Expert packages may affect specific OEM or system features.
                </span>
              </div>
            )}

            <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-workspace-card">
              {visibleCandidates.length === 0 ? (
                <div className="py-8 text-center text-slate-400">
                  Select at least one tier above to review packages.
                </div>
              ) : (
                visibleCandidates.map((pkg) => {
                  const checked = !excludedIds.has(pkg.packageId)
                  return (
                    <label
                      key={pkg.packageId}
                      className="flex items-start gap-3 px-3 py-2.5 hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePackage(pkg.packageId)}
                        className="mt-0.5 h-3.5 w-3.5 accent-[#e83d50]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-mono font-semibold text-slate-900">
                            {pkg.packageId}
                          </span>
                          <Badge
                            tone={
                              pkg.removalTier === 'Recommended'
                                ? 'emerald'
                                : pkg.removalTier === 'Advanced'
                                  ? 'cyan'
                                  : 'orange'
                            }
                          >
                            {pkg.removalTier}
                          </Badge>
                          {pkg.listCategory && (
                            <span className="text-[11px] text-slate-400">{pkg.listCategory}</span>
                          )}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">
                          {pkg.description || 'No description'}
                        </div>
                      </div>
                    </label>
                  )
                })
              )}
            </div>

            <div className="flex justify-between pt-2">
              <Button variant="ghost" onClick={() => setStep('scan')}>
                Back
              </Button>
              <Button
                variant="primary"
                disabled={selectedPackageIds.length === 0}
                onClick={() => setStep('snapshot')}
              >
                Continue ({selectedPackageIds.length})
              </Button>
            </div>
          </div>
        )}

        {/* Step 3: Safety Snapshot */}
        {step === 'snapshot' && (
          <div className="space-y-4 py-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createSnapshot}
                  onChange={(e) => setCreateSnapshot(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#e83d50]"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <Camera className="h-4 w-4 text-[#e83d50]" />
                    Create restore snapshot before disabling packages
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Recommended: captures all current enabled/disabled states so you can roll back in one click.
                  </p>
                  {createSnapshot && (
                    <input
                      value={snapshotName}
                      onChange={(e) => setSnapshotName(e.target.value)}
                      className="mt-2.5 h-8 w-full rounded-md border border-slate-200 bg-workspace-card px-2.5 text-xs text-slate-900 focus:border-[#e83d50] focus:outline-none"
                      placeholder="Snapshot label"
                    />
                  )}
                </div>
              </label>
            </div>

            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                Will execute <code className="font-mono">pm disable-user --user 0</code> on{' '}
                <strong>{selectedPackageIds.length}</strong> package(s). This is non-destructive and reversible.
              </span>
            </div>

            <div className="flex justify-between pt-2">
              <Button variant="ghost" onClick={() => setStep('select')}>
                Back
              </Button>
              <Button variant="primary" onClick={() => void handleApply()}>
                Disable {selectedPackageIds.length} Bloatware Packages
              </Button>
            </div>
          </div>
        )}

        {/* Step 4: Apply */}
        {step === 'apply' && (
          <div className="space-y-4 py-3">
            {running ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                  <span>Disabling selected packages...</span>
                  <span className="font-mono tabular-nums">
                    {progress ? `${progress.current} / ${progress.total}` : 'Starting...'}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-[#e83d50] transition-all duration-150"
                    style={{
                      width: progress && progress.total > 0 ? `${Math.round((progress.current / progress.total) * 100)}%` : '10%'
                    }}
                  />
                </div>
                {progress && (
                  <div className="truncate font-mono text-[11px] text-slate-500">
                    {progress.packageId}
                  </div>
                )}
              </div>
            ) : summary ? (
              <div className="space-y-3 text-center">
                <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-500" />
                <div className="text-sm font-bold text-slate-900">Debloat Complete</div>
                <div className="font-mono text-xs text-slate-600 tabular-nums">
                  {summary.succeeded} disabled • {summary.failed} failed/skipped
                  {summary.snapCreated ? ' • Restore snapshot saved' : ''}
                </div>
                <div className="pt-2">
                  <Button variant="primary" onClick={() => onOpenChange(false)}>
                    Done
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </Modal>
  )
}
