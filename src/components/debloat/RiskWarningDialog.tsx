import { AlertTriangle, Camera } from 'lucide-react'
import type { PackageBatchAction, PackageEntry } from '@shared/types'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'

interface RiskWarningDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  action: PackageBatchAction
  packages: PackageEntry[]
  busy: boolean
  onCreateSnapshotFirst: () => Promise<void>
  onConfirm: () => Promise<void>
}

export function RiskWarningDialog({
  open,
  onOpenChange,
  action,
  packages,
  busy,
  onCreateSnapshotFirst,
  onConfirm
}: RiskWarningDialogProps) {
  const highRiskCount = packages.filter(
    (p) => p.removalTier === 'Expert' || p.removalTier === 'Unsafe'
  ).length
  const hasNeededBy = packages.filter((p) => p.neededBy.length > 0)

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Confirm Risky Package Operation"
      description={`You are about to run "${action}" on ${packages.length} package(s).`}
      className="max-w-xl"
    >
      <div className="space-y-3 text-xs">
        <div className="flex items-start gap-2.5 rounded-md border border-rose-200 bg-rose-50 p-3 text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          <div className="space-y-1">
            {action === 'uninstall' && (
              <div>
                <strong>Uninstall (--user 0)</strong> removes the package for the current user.
                Reinstalling requires <code className="font-mono">cmd package install-existing</code>.
              </div>
            )}
            {highRiskCount > 0 && (
              <div>
                <strong>{highRiskCount}</strong> selected package(s) are marked{' '}
                <Badge tone="orange">Expert</Badge> or <Badge tone="rose">Unsafe</Badge> in UAD-ng
                and may break system features or boot stability.
              </div>
            )}
          </div>
        </div>

        {hasNeededBy.length > 0 && (
          <div className="max-h-32 overflow-y-auto rounded-md border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
            <div className="mb-1 font-semibold">Dependency Warnings (neededBy):</div>
            {hasNeededBy.map((p) => (
              <div key={p.packageId} className="font-mono text-[11px]">
                {p.packageId} &larr; {p.neededBy.join(', ')}
              </div>
            ))}
          </div>
        )}

        <div className="max-h-36 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-700">
          {packages.map((p) => (
            <div key={p.packageId} className="flex items-center justify-between py-0.5">
              <span className="truncate">{p.packageId}</span>
              <span className="ml-2 shrink-0 text-slate-400">{p.removalTier}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <Button
            variant="cyan"
            disabled={busy}
            onClick={() => void onCreateSnapshotFirst()}
          >
            <Camera className="h-3.5 w-3.5" />
            Create Snapshot First
          </Button>

          <div className="flex gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void onConfirm()}>
              {busy ? 'Executing...' : `Proceed (${action})`}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
