import { RefreshCw } from 'lucide-react'
import { IPC_CHANNELS } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Button } from '@/components/ui/Button'

export function StatusBanners() {
  const adbServerRunning = useDeviceStore((s) => s.adbServerRunning)
  const devices = useDeviceStore((s) => s.devices)
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const activeDevice = devices.find((d) => d.id === activeDeviceId)

  const handleRestartServer = async () => {
    try {
      const res = await ipcInvoke<{ serverRunning: boolean }>(IPC_CHANNELS.ADB_RESTART_SERVER)
      pushToast({
        title: res.serverRunning ? 'ADB Server Started' : 'ADB Server Still Offline',
        variant: res.serverRunning ? 'success' : 'error'
      })
    } catch (err) {
      pushToast({
        title: 'ADB Restart Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleReconnectTcp = async () => {
    if (!activeDevice?.host) return
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_CONNECT, {
        host: activeDevice.host,
        port: activeDevice.port
      })
      pushToast({ title: 'Reconnected', description: activeDevice.id, variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Reconnect Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  if (!adbServerRunning) {
    return (
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-1.5 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-rose-500" />
          <span>
            <strong className="text-slate-800">ADB Server Offline</strong> — Socket :5037 unreachable.
          </span>
        </div>
        <Button size="xs" variant="outline" onClick={() => void handleRestartServer()}>
          <RefreshCw className="h-3 w-3 text-[#e83d50]" />
          Start ADB
        </Button>
      </div>
    )
  }

  if (activeDevice && activeDevice.status === 'unauthorized') {
    return (
      <div className="flex items-center justify-between border-b border-slate-200 bg-amber-50/60 px-6 py-1.5 text-xs text-slate-700">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          <span>
            <strong className="text-slate-900">Device Unauthorized:</strong> Unlock{' '}
            <code className="font-mono">{activeDevice.id}</code> and accept &ldquo;Allow USB debugging&rdquo;.
          </span>
        </div>
      </div>
    )
  }

  if (activeDevice && !activeDevice.isConnected && activeDevice.status === 'unknown') {
    return <div className="border-b border-slate-200 bg-slate-50 px-6 py-1.5 text-xs text-slate-600">Device tracking unavailable. Waiting for ADB to confirm connection state.</div>
  }

  if (activeDevice && (!activeDevice.isConnected || activeDevice.status === 'offline')) {
    return (
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-1.5 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-slate-400" />
          <span>
            <strong className="text-slate-800">Device Offline:</strong>{' '}
            <code className="font-mono">{activeDevice.id}</code> is unreachable.
          </span>
        </div>
        {activeDevice.connectionType === 'tcpip' && activeDevice.host && (
          <Button size="xs" variant="outline" onClick={() => void handleReconnectTcp()}>
            <RefreshCw className="h-3 w-3 text-[#e83d50]" />
            Reconnect TCP/IP
          </Button>
        )}
      </div>
    )
  }

  return null
}
