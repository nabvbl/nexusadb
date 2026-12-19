import { useState } from 'react'
import { ChevronDown, Edit3, PlugZap, Trash2, Usb, Wifi, WifiOff } from 'lucide-react'
import { IPC_CHANNELS, type TrackedDevice } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'

function statusDotClass(device: TrackedDevice | undefined): string {
  if (!device || !device.isConnected) return 'bg-slate-400'
  if (device.status === 'device') return 'bg-emerald-500'
  if (device.status === 'unauthorized') return 'bg-amber-500'
  return 'bg-rose-500'
}

function getDeviceInitials(device: TrackedDevice | undefined): string {
  if (!device) return 'ND'
  const words = (device.label || device.id).trim().split(/\s+/)
  if (words.length >= 2) {
    return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase()
  }
  return (device.label || device.id).slice(0, 2).toUpperCase()
}

export function DeviceSwitcher() {
  const devices = useDeviceStore((s) => s.devices)
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)
  const setActiveDeviceId = useDeviceStore((s) => s.setActiveDeviceId)
  const connectModalOpen = useDeviceStore((s) => s.connectModalOpen)
  const setConnectModalOpen = useDeviceStore((s) => s.setConnectModalOpen)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const [open, setOpen] = useState(false)
  const [host, setHost] = useState('')
  const [port, setPort] = useState('5555')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)

  const [renameTarget, setRenameTarget] = useState<TrackedDevice | null>(null)
  const [renameValue, setRenameValue] = useState('')

  const activeDevice = devices.find((d) => d.id === activeDeviceId)

  const handleConnect = async () => {
    if (!host.trim()) return
    setBusy(true)
    try {
      const res = await ipcInvoke<{ id: string }>(IPC_CHANNELS.ADB_CONNECT, {
        host: host.trim(),
        port: Number(port) || 5555,
        label: label.trim() || undefined
      })
      setActiveDeviceId(res.id)
      setConnectModalOpen(false)
      setHost('')
      setLabel('')
      pushToast({ title: 'TCP/IP Connected', description: res.id, variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Connection Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setBusy(false)
    }
  }

  const handleEnableTcpip = async (dev: TrackedDevice) => {
    setBusy(true)
    try {
      const res = await ipcInvoke<{ port: number }>(IPC_CHANNELS.ADB_TCPIP, {
        deviceId: dev.id,
        port: 5555
      })
      pushToast({
        title: 'TCP/IP Mode Enabled',
        description: `Device listening on port ${res.port}. You can now connect wirelessly.`,
        variant: 'success'
      })
    } catch (err) {
      pushToast({
        title: 'Failed to enable TCP/IP',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setBusy(false)
    }
  }

  const handleDisconnect = async (dev: TrackedDevice) => {
    if (!dev.host) return
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_DISCONNECT, { host: dev.host, port: dev.port })
      pushToast({ title: 'Disconnected', description: dev.id, variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Disconnect failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleRename = async () => {
    if (!renameTarget || !renameValue.trim()) return
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_SET_LABEL, {
        deviceId: renameTarget.id,
        label: renameValue.trim()
      })
      setRenameTarget(null)
      pushToast({ title: 'Device renamed', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Rename failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleRemoveSaved = async (dev: TrackedDevice) => {
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_REMOVE_SAVED, dev.id)
      pushToast({ title: 'Removed saved device', description: dev.label, variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Remove failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1 pr-2.5 text-xs transition-colors hover:border-slate-300 hover:bg-slate-100 cursor-pointer"
        title={activeDevice ? `${activeDevice.label} (${activeDevice.id})` : 'Select device'}
      >
        <div className="relative flex h-7 w-7 items-center justify-center rounded-md bg-[#34373e] font-mono text-[11px] font-bold text-white">
          {getDeviceInitials(activeDevice)}
          <span
            className={cn(
              'absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-workspace-card',
              statusDotClass(activeDevice)
            )}
          />
        </div>
        <span className="hidden max-w-[130px] truncate font-medium text-slate-700 sm:inline">
          {activeDevice ? activeDevice.label : 'No device'}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-11 z-50 w-[420px] rounded-lg border border-slate-200 bg-workspace-card p-2 shadow-xl">
            <div className="mb-1.5 flex items-center justify-between px-2 py-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Devices ({devices.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  setConnectModalOpen(true)
                }}
                className="text-[11px] font-medium text-[#e83d50] hover:underline cursor-pointer"
              >
                + Add TCP/IP Host
              </button>
            </div>

            {devices.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-400">
                Connect an Android device via USB or TCP/IP.
              </div>
            ) : (
              <div className="max-h-80 space-y-1 overflow-y-auto">
                {devices.map((dev) => {
                  const selected = dev.id === activeDeviceId
                  return (
                    <div
                      key={dev.id}
                      className={cn(
                        'flex items-center justify-between rounded-md border px-2.5 py-2 text-xs',
                        selected
                          ? 'border-[#e83d50]/40 bg-emerald-50/50'
                          : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveDeviceId(dev.id)
                          setOpen(false)
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                      >
                        <span className={cn('h-2 w-2 shrink-0 rounded-full', statusDotClass(dev))} />
                        {dev.connectionType === 'tcpip' ? (
                          <Wifi className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                        ) : (
                          <Usb className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-semibold text-slate-900">{dev.label}</span>
                            <Badge tone={dev.connectionType === 'tcpip' ? 'cyan' : 'emerald'}>
                              {dev.connectionType === 'tcpip' ? 'TCP' : 'USB'}
                            </Badge>
                          </div>
                          <div className="truncate font-mono text-[11px] text-slate-500">
                            {dev.id} • {dev.isConnected ? dev.status : 'saved/offline'}
                            {dev.androidVersion ? ` • Android ${dev.androidVersion}` : ''}
                          </div>
                        </div>
                      </button>

                      <div className="ml-2 flex items-center gap-1">
                        {dev.isConnected && dev.connectionType === 'usb' && dev.status === 'device' && (
                          <button
                            type="button"
                            title="Enable adb tcpip 5555"
                            onClick={() => void handleEnableTcpip(dev)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-sky-600 cursor-pointer"
                          >
                            <PlugZap className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {dev.isConnected && dev.connectionType === 'tcpip' && dev.host && (
                          <button
                            type="button"
                            title="Disconnect TCP/IP"
                            onClick={() => void handleDisconnect(dev)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-amber-600 cursor-pointer"
                          >
                            <WifiOff className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {!dev.isConnected && dev.connectionType === 'tcpip' && dev.host && (
                          <button
                            type="button"
                            title="Reconnect TCP/IP"
                            onClick={() => {
                              setHost(dev.host ?? '')
                              setPort(String(dev.port))
                              setLabel(dev.label)
                              setOpen(false)
                              setConnectModalOpen(true)
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-sky-600 cursor-pointer"
                          >
                            <Wifi className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Rename device"
                          onClick={() => {
                            setRenameTarget(dev)
                            setRenameValue(dev.label)
                          }}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {!dev.isConnected && (
                          <button
                            type="button"
                            title="Remove saved device"
                            onClick={() => void handleRemoveSaved(dev)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}

      <Modal
        open={connectModalOpen}
        onOpenChange={setConnectModalOpen}
        title="Connect TCP/IP Device"
        description="Connect to an Android device over LAN, VPN, or mesh network."
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Host / IP Address</label>
            <Input
              placeholder="192.0.2.10"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              className="font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Port</label>
              <Input
                placeholder="5555"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Nickname (optional)</label>
              <Input
                placeholder="Lab Pixel"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setConnectModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={busy || !host.trim()} onClick={() => void handleConnect()}>
              {busy ? 'Connecting...' : 'Connect'}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(renameTarget)}
        onOpenChange={(v) => !v && setRenameTarget(null)}
        title="Rename Device"
        description={renameTarget?.id}
      >
        <div className="space-y-3">
          <Input
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            placeholder="Device nickname"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void handleRename()}>
              Save
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
