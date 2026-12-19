import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Activity, RefreshCw, Search, Square } from 'lucide-react'
import { IPC_CHANNELS, type ProcessEntry } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'

interface ProcessManagerModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  deviceId: string | null
  isReady: boolean
}

export function ProcessManagerModal({
  open,
  onOpenChange,
  deviceId,
  isReady
}: ProcessManagerModalProps) {
  const pushToast = useDeviceStore((s) => s.pushToast)
  const [search, setSearch] = useState('')
  const [stoppingPkg, setStoppingPkg] = useState<string | null>(null)

  const procsQuery = useQuery({
    queryKey: ['processes', deviceId],
    queryFn: () => ipcInvoke<ProcessEntry[]>(IPC_CHANNELS.ADB_PROCESSES, deviceId!),
    enabled: Boolean(open && deviceId && isReady)
  })

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (procsQuery.data ?? []).filter(
      (p) => !q || p.name.toLowerCase().includes(q) || String(p.pid).includes(q)
    )
  }, [procsQuery.data, search])

  const handleForceStop = async (procName: string) => {
    if (!deviceId) return
    const pkg = procName.split(':')[0]
    if (!/^[a-zA-Z0-9._-]+$/.test(pkg) || !pkg.includes('.')) {
      pushToast({
        title: 'Cannot force-stop system binary',
        description: procName,
        variant: 'warning'
      })
      return
    }
    setStoppingPkg(pkg)
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_FORCE_STOP, { deviceId, packageId: pkg })
      pushToast({ title: 'Force-stopped', description: pkg, variant: 'success' })
      void procsQuery.refetch()
    } catch (err) {
      pushToast({
        title: 'Force-stop failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setStoppingPkg(null)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Live Process & RAM Manager"
      description="Top active processes on device (top -n 1 -b -m 25). Force-stop heavy Android apps."
      className="max-w-3xl"
    >
      <div className="space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter process or PID..."
              className="pl-8 font-mono"
            />
          </div>
          <Button
            size="xs"
            variant="outline"
            disabled={!isReady || procsQuery.isFetching}
            onClick={() => void procsQuery.refetch()}
          >
            <RefreshCw className={`h-3 w-3 ${procsQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>

        <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
              <tr>
                <th className="px-3 py-2">PID</th>
                <th className="px-3 py-2">Process / Package</th>
                <th className="px-3 py-2 text-right">CPU %</th>
                <th className="px-3 py-2 text-right">MEM %</th>
                <th className="px-3 py-2 text-right">RSS</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {procsQuery.isLoading ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                    Reading live process table...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                    <Activity className="mx-auto mb-1.5 h-5 w-5 text-slate-300" />
                    No matching processes.
                  </td>
                </tr>
              ) : (
                filtered.map((proc) => {
                  const isAppPkg = proc.name.includes('.') && !proc.name.startsWith('[')
                  return (
                    <tr key={`${proc.pid}-${proc.name}`} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono text-slate-500 tabular-nums">{proc.pid}</td>
                      <td className="max-w-[260px] truncate px-3 py-2 font-mono font-medium text-slate-800">
                        {proc.name}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {proc.cpuPercent.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                        {proc.memPercent.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500">
                        {proc.rssKb > 1024 ? `${(proc.rssKb / 1024).toFixed(1)} MB` : `${proc.rssKb} KB`}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {isAppPkg && (
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={stoppingPkg === proc.name.split(':')[0]}
                            onClick={() => void handleForceStop(proc.name)}
                          >
                            <Square className="h-2.5 w-2.5 text-rose-500" />
                            Force Stop
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  )
}
