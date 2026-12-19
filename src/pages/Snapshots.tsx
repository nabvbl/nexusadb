import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, GitCompare, RotateCcw, Trash2 } from 'lucide-react'
import {
  IPC_CHANNELS,
  type SnapshotDiffItem,
  type SnapshotSummary
} from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'

export function Snapshots() {
  const queryClient = useQueryClient()
  const devices = useDeviceStore((s) => s.devices)
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const activeDevice = devices.find((d) => d.id === activeDeviceId)
  const isReady = Boolean(activeDevice && activeDevice.isConnected && activeDevice.status === 'device')

  const [snapshotName, setSnapshotName] = useState('')
  const [creating, setCreating] = useState(false)
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(null)
  const [diffItems, setDiffItems] = useState<SnapshotDiffItem[] | null>(null)
  const [diffBusy, setDiffBusy] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [selectedForRestore, setSelectedForRestore] = useState<string[]>([])

  const snapshotsQuery = useQuery({
    queryKey: ['snapshots', activeDeviceId],
    queryFn: () => ipcInvoke<SnapshotSummary[]>(IPC_CHANNELS.SNAPSHOT_LIST, activeDeviceId ?? undefined)
  })

  const handleCreate = async () => {
    if (!activeDeviceId) return
    setCreating(true)
    try {
      const name = snapshotName.trim() || `Snapshot ${new Date().toLocaleString()}`
      await ipcInvoke(IPC_CHANNELS.SNAPSHOT_CREATE, { deviceId: activeDeviceId, name })
      setSnapshotName('')
      await queryClient.invalidateQueries({ queryKey: ['snapshots'] })
      pushToast({ title: 'Snapshot Captured', description: name, variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Snapshot Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await ipcInvoke(IPC_CHANNELS.SNAPSHOT_DELETE, id)
      if (selectedSnapshotId === id) {
        setSelectedSnapshotId(null)
        setDiffItems(null)
      }
      await queryClient.invalidateQueries({ queryKey: ['snapshots'] })
      pushToast({ title: 'Snapshot deleted', variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleComputeDiff = async (snapshotId: string) => {
    if (!activeDeviceId) return
    setSelectedSnapshotId(snapshotId)
    setDiffBusy(true)
    try {
      const items = await ipcInvoke<SnapshotDiffItem[]>(IPC_CHANNELS.SNAPSHOT_DIFF, {
        deviceId: activeDeviceId,
        snapshotId
      })
      const changed = items.filter((i) => i.changeType !== 'unchanged')
      setDiffItems(changed)
      setSelectedForRestore(changed.filter((i) => i.savedState !== null).map((i) => i.packageId))
    } catch (err) {
      pushToast({
        title: 'Diff failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setDiffBusy(false)
    }
  }

  const handleRestore = async (selective: boolean) => {
    if (!activeDeviceId || !selectedSnapshotId) return
    setRestoring(true)
    try {
      const res = await ipcInvoke<{ succeeded: number; failed: number }>(
        IPC_CHANNELS.SNAPSHOT_RESTORE,
        {
          connectionGeneration: useDeviceStore.getState().devices.find(d => d.id === activeDeviceId)?.connectionGeneration,
          deviceId: activeDeviceId,
          snapshotId: selectedSnapshotId,
          packageIds: selective ? selectedForRestore : undefined
        }
      )
      await handleComputeDiff(selectedSnapshotId)
      pushToast({
        title: 'Rollback Complete',
        description: `${res.succeeded} restored, ${res.failed} failed`,
        variant: res.failed > 0 ? 'warning' : 'success'
      })
    } catch (err) {
      pushToast({
        title: 'Restore Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setRestoring(false)
    }
  }

  const toggleSelect = (pkgId: string) => {
    setSelectedForRestore((prev) =>
      prev.includes(pkgId) ? prev.filter((id) => id !== pkgId) : [...prev, pkgId]
    )
  }

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Snapshots</h1>
          <p className="mt-1 text-xs text-slate-500">
            Capture point-in-time package states and restore selectively or fully.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Input
            value={snapshotName}
            onChange={(e) => setSnapshotName(e.target.value)}
            placeholder="Snapshot label (optional)"
            className="w-56"
          />
          <Button
            variant="primary"
            disabled={!isReady || creating}
            onClick={() => void handleCreate()}
          >
            <Camera className="h-3.5 w-3.5" />
            {creating ? 'Capturing...' : 'Capture Snapshot'}
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="flex min-h-0 flex-col lg:col-span-5">
          <CardHeader>
            <CardTitle>Saved Snapshots ({snapshotsQuery.data?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent className="min-h-0 flex-1 space-y-2 overflow-y-auto">
            {(snapshotsQuery.data ?? []).length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                No snapshots captured yet for this device.
              </div>
            ) : (
              (snapshotsQuery.data ?? []).map((snap) => (
                <div
                  key={snap.id}
                  className={`flex items-center justify-between rounded-lg border p-3 text-xs transition-colors ${
                    selectedSnapshotId === snap.id
                      ? 'border-[#e83d50]/50 bg-emerald-50/40'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-900">{snap.name}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {snap.packageCount} pkgs • {new Date(snap.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="ml-2 flex items-center gap-1">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={!isReady || diffBusy}
                      onClick={() => void handleComputeDiff(snap.id)}
                    >
                      <GitCompare className="h-3 w-3 text-[#e83d50]" />
                      Diff
                    </Button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(snap.id)}
                      className="rounded p-1.5 text-slate-400 hover:bg-workspace-card hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="flex min-h-0 flex-col lg:col-span-7">
          <CardHeader>
            <CardTitle>State Diff &amp; Restore</CardTitle>
            {diffItems && diffItems.length > 0 && (
              <div className="flex gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={!isReady || restoring || selectedForRestore.length === 0}
                  onClick={() => void handleRestore(true)}
                >
                  Restore Selected ({selectedForRestore.length})
                </Button>
                <Button
                  size="xs"
                  variant="primary"
                  disabled={!isReady || restoring}
                  onClick={() => void handleRestore(false)}
                >
                  <RotateCcw className="h-3 w-3" />
                  Restore All
                </Button>
              </div>
            )}
          </CardHeader>
          <CardContent className="min-h-0 flex-1 overflow-y-auto">
            {!selectedSnapshotId ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Select a snapshot and click <span className="font-semibold text-[#e83d50]">Diff</span> to compare
                against current device state.
              </div>
            ) : diffBusy ? (
              <div className="py-12 text-center text-xs text-slate-500">Computing package diff...</div>
            ) : diffItems && diffItems.length === 0 ? (
              <div className="py-12 text-center text-xs font-medium text-emerald-600">
                Device package states match this snapshot 100%.
              </div>
            ) : (
              <div className="space-y-1.5">
                {(diffItems ?? []).map((item) => (
                  <div
                    key={item.packageId}
                    className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {item.savedState !== null && (
                        <input
                          type="checkbox"
                          checked={selectedForRestore.includes(item.packageId)}
                          onChange={() => toggleSelect(item.packageId)}
                          className="accent-[#e83d50] cursor-pointer"
                        />
                      )}
                      <span className="truncate font-mono text-slate-800">{item.packageId}</span>
                    </div>
                    <div className="ml-2 flex shrink-0 items-center gap-2 font-mono text-[11px]">
                      <Badge tone="neutral">{item.savedState ?? 'none'}</Badge>
                      <span className="text-slate-400">&rarr;</span>
                      <Badge tone="amber">{item.currentState ?? 'none'}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
