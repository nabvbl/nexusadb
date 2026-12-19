import { Square } from 'lucide-react'
import { IPC_CHANNELS } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'

export function ScrcpyStatusPill() {
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)
  const scrcpyStatuses = useDeviceStore((s) => s.scrcpyStatuses)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const activeStatus = activeDeviceId ? scrcpyStatuses[activeDeviceId] : undefined
  const anyRunning = Object.values(scrcpyStatuses).find((s) => s.running)
  const target = activeStatus?.running ? activeStatus : anyRunning

  if (!target || !target.running) {
    return null
  }

  const handleStop = async () => {
    try {
      await ipcInvoke(IPC_CHANNELS.SCRCPY_STOP, target.deviceId)
      pushToast({ title: 'scrcpy stopped', description: target.presetName ?? target.deviceId, variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Failed to stop scrcpy',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  return (
    <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs">
      <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
      <span className="font-semibold text-emerald-700">{target.presetName ?? 'scrcpy'}</span>
      {target.pid && <span className="font-mono text-[10px] text-emerald-600">PID {target.pid}</span>}
      <button
        type="button"
        onClick={() => void handleStop()}
        className="ml-1 inline-flex items-center gap-1 rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-600 cursor-pointer"
      >
        <Square className="h-2.5 w-2.5 fill-current" />
        Stop
      </button>
    </div>
  )
}
