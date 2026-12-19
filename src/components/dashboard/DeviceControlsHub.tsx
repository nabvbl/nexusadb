import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Camera,
  Cpu,
  EyeOff,
  MonitorPlay,
  Power,
  RotateCcw,
  Sliders,
  Square,
  Volume2,
  VolumeX
} from 'lucide-react'
import {
  type HardwareInfo,
  IPC_CHANNELS,
  type RebootMode,
  type ScrcpyPreset,
  type TrackedDevice
} from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'

const COMMON_STATUS_ICONS = [
  { id: 'bluetooth', label: 'Bluetooth' },
  { id: 'alarm_clock', label: 'Alarm Clock' },
  { id: 'nfc', label: 'NFC' },
  { id: 'rotate', label: 'Auto-Rotate' },
  { id: 'wifi', label: 'Wi-Fi' },
  { id: 'hotspot', label: 'Hotspot' },
  { id: 'zen', label: 'Do Not Disturb' },
  { id: 'cast', label: 'Cast' },
  { id: 'managed_profile', label: 'Work Profile' },
  { id: 'volume', label: 'Volume / Vibrate' }
]

function presetToArgs(preset: ScrcpyPreset): string {
  const parts: string[] = []
  if (preset.maxSize) parts.push('-m', String(preset.maxSize))
  if (preset.bitRate) parts.push('-b', preset.bitRate)
  if (preset.maxFps) parts.push('--max-fps', String(preset.maxFps))
  if (preset.turnScreenOff) parts.push('-S')
  if (preset.stayAwake) parts.push('-w')
  if (preset.extraFlags) parts.push(preset.extraFlags)
  return parts.join(' ')
}

interface DeviceControlsHubProps {
  device: TrackedDevice | undefined
  isReady: boolean
  onOpenDisplayEditor: () => void
  onReboot: (mode: RebootMode) => Promise<void>
}

export function DeviceControlsHub({
  device,
  isReady,
  onOpenDisplayEditor,
  onReboot
}: DeviceControlsHubProps) {
  const scrcpyStatuses = useDeviceStore((s) => s.scrcpyStatuses)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const [selectedPresetId, setSelectedPresetId] = useState<string>('')
  const [customArgs, setCustomArgs] = useState<string>('')
  const [recordVideo, setRecordVideo] = useState(false)
  const [rebootMenuOpen, setRebootMenuOpen] = useState(false)
  const [iconsModalOpen, setIconsModalOpen] = useState(false)
  const [hiddenIcons, setHiddenIcons] = useState<string[]>([])
  const [savingIcons, setSavingIcons] = useState(false)
  const [takingShot, setTakingShot] = useState(false)

  const hwQuery = useQuery({
    queryKey: ['hardware-info', device?.id, device?.connectionGeneration],
    queryFn: () => ipcInvoke<HardwareInfo>(IPC_CHANNELS.ADB_HARDWARE_INFO, device!.id),
    enabled: Boolean(device?.id && isReady)
  })

  const presetsQuery = useQuery({
    queryKey: ['scrcpy-presets'],
    queryFn: () => ipcInvoke<ScrcpyPreset[]>(IPC_CHANNELS.SCRCPY_LIST_PRESETS)
  })

  useEffect(() => {
    const list = presetsQuery.data ?? []
    if (list.length > 0 && !selectedPresetId) {
      setSelectedPresetId(list[0].id)
      setCustomArgs(presetToArgs(list[0]))
    }
  }, [presetsQuery.data, selectedPresetId])

  const activeStatus = device ? scrcpyStatuses[device.id] : undefined
  const hw = hwQuery.data

  const sendKey = async (keyCode: number, label: string) => {
    if (!device || !isReady) return
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_KEYEVENT, { deviceId: device.id, keyCode })
      pushToast({ title: `Keyevent: ${label}`, variant: 'info' })
    } catch (err) {
      pushToast({
        title: `Keyevent failed (${label})`,
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleScreenshot = async () => {
    if (!device || !isReady) return
    setTakingShot(true)
    try {
      const res = await ipcInvoke<{ path: string }>(IPC_CHANNELS.ADB_SCREENSHOT, device.id)
      pushToast({
        title: 'Screenshot Saved',
        description: res.path,
        variant: 'success',
        action: {
          label: 'Open Folder',
          onClick: () => void ipcInvoke(IPC_CHANNELS.FILES_SHOW_IN_FOLDER, res.path)
        }
      })
    } catch (err) {
      pushToast({
        title: 'Screenshot Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setTakingShot(false)
    }
  }

  const openStatusBarModal = async () => {
    if (!device || !isReady) return
    setIconsModalOpen(true)
    try {
      const current = await ipcInvoke<string[]>(IPC_CHANNELS.ADB_GET_ICON_BLACKLIST, device.id)
      setHiddenIcons(current)
    } catch {
      setHiddenIcons([])
    }
  }

  const saveStatusBarIcons = async () => {
    if (!device) return
    setSavingIcons(true)
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_SET_ICON_BLACKLIST, {
        deviceId: device.id,
        icons: hiddenIcons
      })
      setIconsModalOpen(false)
      pushToast({ title: 'Status Bar Icons Updated', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Update Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setSavingIcons(false)
    }
  }

  const handleLaunchScrcpy = async () => {
    if (!device || !isReady || !selectedPresetId) return
    try {
      await ipcInvoke(IPC_CHANNELS.SCRCPY_LAUNCH, {
        deviceId: device.id,
        presetId: selectedPresetId,
        recordVideo,
        customArgs
      })
      pushToast({ title: 'scrcpy launched', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Failed to launch scrcpy',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleStopScrcpy = async () => {
    if (!device) return
    try {
      await ipcInvoke(IPC_CHANNELS.SCRCPY_STOP, device.id)
      pushToast({ title: 'scrcpy stopped', variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Failed to stop scrcpy',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Column: Hardware Info Card */}
        <div className="rounded-lg border border-slate-200 bg-workspace-card p-4 shadow-2xs lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Cpu className="h-4 w-4 text-[#e83d50]" />
              Hardware Info
            </div>
            {device && (
              <Badge tone={isReady ? 'emerald' : 'neutral'}>
                {isReady ? 'ONLINE' : 'OFFLINE'}
              </Badge>
            )}
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            {[
              { label: 'Model', value: hw?.model ?? device?.model ?? '—' },
              { label: 'Manufacturer', value: hw?.manufacturer ?? '—' },
              { label: 'Serial (S/N)', value: hw?.serial ?? device?.id ?? '—' },
              { label: 'CPU / Platform', value: hw?.cpuPlatform ?? '—' },
              { label: 'ABI', value: hw?.abi ?? '—' },
              {
                label: 'Android / SDK',
                value:
                  hw?.androidVersion || device?.androidVersion
                    ? `${hw?.androidVersion ?? device?.androidVersion} (API ${hw?.sdkVersion ?? device?.sdkVersion ?? '—'})`
                    : '—'
              },
              { label: 'Build / ROM ID', value: hw?.buildId ?? '—' },
              { label: 'Security Patch', value: hw?.securityPatch ?? '—' }
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3 py-2">
                <span className="text-slate-500">{row.label}</span>
                <span className="max-w-[190px] truncate font-mono font-medium text-slate-900">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Center Column: Interactive Phone Control Frame */}
        <div className="flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-workspace-card p-4 shadow-2xs lg:col-span-4">
          <div className="mb-3 flex w-full items-center justify-between">
            <span className="text-sm font-semibold text-slate-800">Device Controls</span>
            <span className="font-mono text-[11px] text-slate-400">keyevent &amp; tools</span>
          </div>

          <div className="flex items-center gap-4">
            {/* Left-side quick utility buttons */}
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={!isReady}
                onClick={() => void openStatusBarModal()}
                title="Status Bar Icons"
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] font-medium text-slate-700 hover:border-[#e83d50] hover:bg-emerald-50/40 disabled:opacity-45 cursor-pointer"
              >
                <EyeOff className="h-3.5 w-3.5 text-[#e83d50]" />
                Status Bar
              </button>

              <button
                type="button"
                disabled={!isReady}
                onClick={onOpenDisplayEditor}
                title="Screen Resolution & DPI"
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] font-medium text-slate-700 hover:border-[#e83d50] hover:bg-emerald-50/40 disabled:opacity-45 cursor-pointer"
              >
                <Sliders className="h-3.5 w-3.5 text-sky-600" />
                Size / DPI
              </button>

              <button
                type="button"
                disabled={!isReady || takingShot}
                onClick={() => void handleScreenshot()}
                title="Take Screenshot"
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] font-medium text-slate-700 hover:border-[#e83d50] hover:bg-emerald-50/40 disabled:opacity-45 cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5 text-amber-500" />
                {takingShot ? 'Saving...' : 'Screenshot'}
              </button>

              <div className="relative">
                <button
                  type="button"
                  disabled={!isReady}
                  onClick={() => setRebootMenuOpen((v) => !v)}
                  title="Reboot Menu"
                  className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] font-medium text-slate-700 hover:border-[#e83d50] hover:bg-emerald-50/40 disabled:opacity-45 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-rose-500" />
                  Reboot
                </button>
                {rebootMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setRebootMenuOpen(false)} />
                    <div className="absolute left-0 top-10 z-40 w-36 rounded-lg border border-slate-200 bg-workspace-card p-1 shadow-xl">
                      {(['normal', 'recovery', 'bootloader'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            setRebootMenuOpen(false)
                            void onReboot(mode)
                          }}
                          className="block w-full rounded px-2.5 py-1.5 text-left text-xs capitalize text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          {mode === 'bootloader' ? 'Fastboot / Bootloader' : mode}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Minimal SVG Phone Frame */}
            <div className="relative flex items-center">
              <div className="relative flex h-[230px] w-[124px] flex-col justify-between rounded-[24px] border-2 border-slate-300 bg-[#0c0d10] p-2.5 shadow-md">
                {/* Speaker Notch */}
                <div className="mx-auto h-1 w-8 rounded-full bg-[#34373e]" />

                {/* Screen Content */}
                <div className="flex flex-1 flex-col items-center justify-center rounded-xl bg-[#23252b] px-2 text-center">
                  <span
                    className={`mb-1.5 h-2 w-2 rounded-full ${
                      isReady ? 'bg-emerald-400' : 'bg-slate-500'
                    }`}
                  />
                  <div className="line-clamp-2 text-[11px] font-semibold text-white">
                    {hw?.model ?? device?.label ?? 'No Device'}
                  </div>
                  <div className="mt-0.5 font-mono text-[9px] text-slate-400">
                    {device ? (isReady ? 'Connected' : device.status) : 'Idle'}
                  </div>
                </div>

                {/* Bottom Nav Keys (Back, Home, Recents) */}
                <div className="mt-2 flex items-center justify-around px-1">
                  <button
                    type="button"
                    disabled={!isReady}
                    title="Back (keyevent 4)"
                    onClick={() => void sendKey(4, 'Back')}
                    className="rounded p-1 text-slate-300 hover:bg-[#34373e] hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    <svg viewBox="0 0 16 16" className="h-3 w-3 fill-current">
                      <path d="M11 2L4 8l7 6V2z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    disabled={!isReady}
                    title="Home (keyevent 3)"
                    onClick={() => void sendKey(3, 'Home')}
                    className="rounded p-1 text-slate-300 hover:bg-[#34373e] hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    <svg viewBox="0 0 16 16" className="h-3 w-3 fill-current">
                      <circle cx="8" cy="8" r="5" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    disabled={!isReady}
                    title="Recents (keyevent 187)"
                    onClick={() => void sendKey(187, 'Recents')}
                    className="rounded p-1 text-slate-300 hover:bg-[#34373e] hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    <svg viewBox="0 0 16 16" className="h-3 w-3 fill-current">
                      <rect x="3" y="3" width="10" height="10" rx="1.5" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Right Side Hardware Buttons */}
              <div className="ml-2 flex flex-col gap-1.5">
                <button
                  type="button"
                  disabled={!isReady}
                  title="Volume Up (keyevent 24)"
                  onClick={() => void sendKey(24, 'Vol +')}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:border-[#e83d50] hover:text-[#e83d50] disabled:opacity-40 cursor-pointer"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!isReady}
                  title="Volume Down (keyevent 25)"
                  onClick={() => void sendKey(25, 'Vol -')}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:border-[#e83d50] hover:text-[#e83d50] disabled:opacity-40 cursor-pointer"
                >
                  <VolumeX className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!isReady}
                  title="Power (keyevent 26)"
                  onClick={() => void sendKey(26, 'Power')}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-rose-500 hover:border-rose-300 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                >
                  <Power className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!isReady}
                  title="Camera (keyevent 27)"
                  onClick={() => void sendKey(27, 'Camera')}
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600 hover:border-[#e83d50] hover:text-[#e83d50] disabled:opacity-40 cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Screen Control (scrcpy) Panel */}
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-workspace-card p-4 shadow-2xs lg:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <MonitorPlay className="h-4 w-4 text-[#e83d50]" />
                Screen Control (scrcpy)
              </div>
              {activeStatus?.running && (
                <Badge tone="emerald">PID {activeStatus.pid ?? '—'}</Badge>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Preset</label>
              <select
                value={selectedPresetId}
                onChange={(e) => {
                  const id = e.target.value
                  setSelectedPresetId(id)
                  const found = (presetsQuery.data ?? []).find((p) => p.id === id)
                  if (found) setCustomArgs(presetToArgs(found))
                }}
                className="h-8 w-full rounded-md border border-slate-200 bg-workspace-card px-2.5 text-xs text-slate-800 focus:border-[#e83d50] focus:outline-none"
              >
                {(presetsQuery.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">
                Arguments (tokenized safely, shell: false)
              </label>
              <Input
                value={customArgs}
                onChange={(e) => setCustomArgs(e.target.value)}
                placeholder="-m 1280 -b 4M --max-fps 30 -w"
                className="font-mono"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={recordVideo}
                onChange={(e) => setRecordVideo(e.target.checked)}
                className="accent-[#e83d50]"
              />
              Capture screen video (--record to Downloads .mp4)
            </label>
          </div>

          <div className="mt-4 flex gap-2">
            {activeStatus?.running ? (
              <Button
                variant="danger"
                className="w-full"
                onClick={() => void handleStopScrcpy()}
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Screen Mirroring (PID {activeStatus.pid})
              </Button>
            ) : (
              <Button
                variant="primary"
                className="w-full"
                disabled={!isReady || !selectedPresetId}
                onClick={() => void handleLaunchScrcpy()}
              >
                <MonitorPlay className="h-4 w-4" />
                Control Your Device Screen
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Status Bar Icon Blacklist Modal */}
      <Modal
        open={iconsModalOpen}
        onOpenChange={setIconsModalOpen}
        title="Status Bar Icon Visibility"
        description="Toggle icons hidden via settings put secure icon_blacklist."
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            {COMMON_STATUS_ICONS.map((icon) => {
              const isHidden = hiddenIcons.includes(icon.id)
              return (
                <label
                  key={icon.id}
                  className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 cursor-pointer"
                >
                  <span className="font-medium text-slate-800">{icon.label}</span>
                  <input
                    type="checkbox"
                    checked={isHidden}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setHiddenIcons((prev) => Array.from(new Set([...prev, icon.id])))
                      } else {
                        setHiddenIcons((prev) => prev.filter((i) => i !== icon.id))
                      }
                    }}
                    className="accent-[#e83d50]"
                  />
                </label>
              )
            })}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setIconsModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={savingIcons} onClick={() => void saveStatusBarIcons()}>
              {savingIcons ? 'Applying...' : 'Apply Blacklist'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
