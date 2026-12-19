import { useEffect, useState } from 'react'
import handset from '@/assets/crimson-handset.png'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  Archive,
  History,
  ShieldCheck,
  FolderOpen,
  Package,
  Terminal,
  BatteryCharging,
  Cpu,
  LayoutGrid,
  Monitor,
  MonitorPlay,
  Moon,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Sliders,
  Smartphone,
  Sparkles,
  Sun,
  Table2,
  Usb,
  Wifi
} from 'lucide-react'
import {
  type AppSettings,
  type DeviceTelemetry,
  type HardwareInfo,
  IPC_CHANNELS,
  type PowerAction,
  type RebootMode,
  type ScrcpyPreset
} from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { useDeviceStore } from '@/store/useDeviceStore'
import { DeviceControlsHub } from '@/components/dashboard/DeviceControlsHub'
import { BloatwareWizardModal } from '@/components/debloat/BloatwareWizardModal'
import { ScrcpyPresetsCard } from '@/components/scrcpy/ScrcpyPresetsCard'
import { ProcessManagerModal } from '@/components/telemetry/ProcessManagerModal'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'

export function Dashboard({ initialView = 'controls' }: { initialView?: 'controls' | 'presets' | 'devices' }) {
  const devices = useDeviceStore((s) => s.devices)
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)
  const setActiveDeviceId = useDeviceStore((s) => s.setActiveDeviceId)
  const setConnectModalOpen = useDeviceStore((s) => s.setConnectModalOpen)
  const pushToast = useDeviceStore((s) => s.pushToast)
  const navigate = useDeviceStore(s => s.setActivePage)

  const [docVisible, setDocVisible] = useState(!document.hidden)
  const [connFilter, setConnFilter] = useState<'all' | 'usb' | 'tcpip'>('all')
  const [viewMode, setViewMode] = useState<'controls' | 'presets' | 'devices'>(initialView)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [procOpen, setProcOpen] = useState(false)

  // Display override modal state
  const [editOpen, setEditOpen] = useState(false)
  const [width, setWidth] = useState('')
  const [height, setHeight] = useState('')
  const [density, setDensity] = useState('')
  const [savingDisplay, setSavingDisplay] = useState(false)

  useEffect(() => {
    const onVis = () => setDocVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  const activeDevice = devices.find((d) => d.id === activeDeviceId)
  const isReady = Boolean(activeDevice && activeDevice.isConnected && activeDevice.status === 'device')

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => ipcInvoke<AppSettings>(IPC_CHANNELS.SETTINGS_GET)
  })

  const presetsQuery = useQuery({
    queryKey: ['scrcpy-presets'],
    queryFn: () => ipcInvoke<ScrcpyPreset[]>(IPC_CHANNELS.SCRCPY_LIST_PRESETS)
  })

  const intervalMs = settingsQuery.data?.telemetryIntervalMs ?? 4000

  const telemetryQuery = useQuery({
    queryKey: ['telemetry', activeDeviceId, activeDevice?.connectionGeneration],
    queryFn: () => ipcInvoke<DeviceTelemetry>(IPC_CHANNELS.ADB_TELEMETRY, activeDeviceId!),
    enabled: Boolean(activeDeviceId && isReady && docVisible),
    refetchInterval: Boolean(activeDeviceId && isReady && docVisible) ? intervalMs : false
  })

  const telemetry = isReady ? telemetryQuery.data : undefined
  const hardware = useQuery({
    queryKey: ['hardware-info', activeDeviceId, activeDevice?.connectionGeneration],
    queryFn: () => ipcInvoke<HardwareInfo>(IPC_CHANNELS.ADB_HARDWARE_INFO, activeDeviceId),
    enabled: isReady
  })
  const ledger = useQuery({
    queryKey: ['operation-ledger'],
    queryFn: () => ipcInvoke<{ id: string; deviceId: string; kind: string; startedAt: string; outcome: string }[]>(IPC_CHANNELS.OPERATIONS_LIST)
  })
  const recentOperations = ledger.data?.filter(item => item.deviceId === activeDeviceId).slice(0, 4) ?? []
  const info = isReady ? hardware.data : undefined


  const handlePower = async (action: PowerAction) => {
    if (!activeDevice) return
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_POWER, { deviceId: activeDevice.id, action })
      pushToast({ title: `Power: ${action}`, description: activeDevice.label, variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Power command failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleReboot = async (mode: RebootMode) => {
    if (!activeDevice) return
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_REBOOT, { deviceId: activeDevice.id, mode })
      pushToast({ title: `Rebooting (${mode})`, description: activeDevice.label, variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Reboot failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleQuickLaunchScrcpy = async () => {
    if (!activeDevice || !isReady) return
    const firstPreset = presetsQuery.data?.[0]
    if (!firstPreset) {
      pushToast({ title: 'No scrcpy preset available', variant: 'warning' })
      return
    }
    try {
      await ipcInvoke(IPC_CHANNELS.SCRCPY_LAUNCH, {
        deviceId: activeDevice.id,
        presetId: firstPreset.id
      })
      pushToast({ title: `Launched ${firstPreset.name}`, variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Failed to launch scrcpy',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const openDisplayEditor = () => {
    setWidth(String(telemetry?.overrideWidth ?? telemetry?.screenWidth ?? ''))
    setHeight(String(telemetry?.overrideHeight ?? telemetry?.screenHeight ?? ''))
    setDensity(String(telemetry?.overrideDensityDpi ?? telemetry?.densityDpi ?? ''))
    setEditOpen(true)
  }

  const handleApplyDisplay = async () => {
    if (!activeDevice) return
    setSavingDisplay(true)
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_SET_DISPLAY, {
        deviceId: activeDevice.id,
        width: width ? Number(width) : null,
        height: height ? Number(height) : null,
        density: density ? Number(density) : null
      })
      setEditOpen(false)
      void telemetryQuery.refetch()
      pushToast({ title: 'Display settings applied', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Display update failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setSavingDisplay(false)
    }
  }

  const handleResetDisplay = async () => {
    if (!activeDevice) return
    setSavingDisplay(true)
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_RESET_DISPLAY, activeDevice.id)
      void telemetryQuery.refetch()
      pushToast({ title: 'Display reset to physical defaults', variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Display reset failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setSavingDisplay(false)
    }
  }

  const batteryLevel = telemetry?.batteryLevel ?? 0
  const memUsedMb = telemetry?.memUsedMb ?? 0
  const memTotalMb = telemetry?.memTotalMb ?? 0
  const memAvailMb = telemetry?.memAvailableMb ?? Math.max(0, memTotalMb - memUsedMb)
  const memUsedPct = telemetry?.memUsedPercent ?? 0
  const activeWidth = telemetry?.overrideWidth ?? telemetry?.screenWidth
  const activeHeight = telemetry?.overrideHeight ?? telemetry?.screenHeight
  const activeDpi = telemetry?.overrideDensityDpi ?? telemetry?.densityDpi

  const filteredDevices = devices.filter((d) =>
    connFilter === 'all' ? true : d.connectionType === connFilter
  )
  const readyCount = devices.filter((d) => d.isConnected && d.status === 'device').length

  return (
    <div className="space-y-5">
      {initialView === 'controls' && <>
      <section className="device-stage">
        <div className="handset-showcase" aria-label="Illustrative handset">
          <div className="handset"><img src={handset} alt=""/><div className="handset-label"><strong>{activeDevice?.label ?? 'NexusADB'}</strong><small>{activeDevice?.androidVersion ? 'Android ' + activeDevice.androidVersion : 'Android device'}</small></div></div>
        </div>
        <div className="stage-content">
          <div className="stage-title"><h1>{activeDevice?.label ?? 'No device selected'}</h1><span className={isReady ? 'overview-status ready' : 'overview-status'}>{isReady ? 'Connected' : activeDevice?.status ?? 'Disconnected'}</span></div>
          <p className="stage-subtitle">{[info?.manufacturer, activeDevice?.model, activeDevice?.androidVersion && 'Android ' + activeDevice.androidVersion].filter(Boolean).join(' \u00b7 ') || 'Connect a device to inspect its details'} {activeDevice && <span className="transport-label">{activeDevice.connectionType === 'usb' ? 'USB' : 'TCP/IP'} &middot; {activeDevice.id}</span>}</p>
          <div className="stage-panels">
            <section className="instrument-panel"><h2>Device information</h2><dl className="detail-list">
              {([['Model', info?.model ?? activeDevice?.model], ['Manufacturer', info?.manufacturer], ['Serial / endpoint', info?.serial ?? activeDevice?.id], ['CPU platform', info?.cpuPlatform], ['Architecture', info?.abi], ['Security patch', info?.securityPatch]]).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? 'Unavailable'}</dd></div>)}
            </dl></section>
            <div className="telemetry-stack">
              <section className="instrument-panel metric-panel"><BatteryCharging size={31} className="text-emerald-400"/><div><div className="metric-label">Battery <span>{telemetry?.batteryTempC != null ? telemetry.batteryTempC + ' \u00b0C' : ''}</span></div><strong>{telemetry?.batteryLevel != null ? batteryLevel + '%' : 'Unavailable'}</strong><small>{telemetry?.batteryStatus ?? 'Waiting for telemetry'}</small><div className="metric-track"><i style={{width: telemetry?.batteryLevel != null ? batteryLevel + '%' : '0%'}}/></div></div></section>
              <section className="instrument-panel metric-panel"><Cpu size={28}/><div><div className="metric-label">Memory <span>{memTotalMb ? memUsedPct + '%' : ''}</span></div><strong>{memTotalMb ? (memUsedMb/1024).toFixed(1) + ' / ' + (memTotalMb/1024).toFixed(1) + ' GB' : 'Unavailable'}</strong><div className="metric-track memory"><i style={{width: memTotalMb ? memUsedPct + '%' : '0%'}}/></div><small>{memTotalMb ? memAvailMb + ' MB available' : 'Waiting for telemetry'}</small></div></section>
            </div>
            <section className="instrument-panel quick-panel"><h2>Quick Actions</h2><div className="quick-grid">
              <Button variant="primary" onClick={() => navigate('install')}><Package size={15}/> Install APK</Button>
              <Button onClick={() => setWizardOpen(true)}><Sparkles size={15}/> Debloat</Button>
              <Button disabled={!isReady} onClick={() => void handleQuickLaunchScrcpy()}><MonitorPlay size={15}/> Screen Mirror</Button>
              <Button onClick={() => navigate('files')}><FolderOpen size={15}/> File Manager</Button>
              <Button disabled={!isReady} onClick={() => void handleReboot('normal')}><Power size={15}/> Reboot</Button>
              <Button disabled={!isReady} onClick={() => void handleReboot('recovery')}><RotateCcw size={15}/> Recovery</Button>
              <Button onClick={() => navigate('console')}><Terminal size={15}/> Console</Button>
              <Button onClick={() => setConnectModalOpen(true)}><Plus size={15}/> Connect</Button>
            </div></section>
          </div>
        </div>
      </section>
      <div className="overview-tabs"><span className="active" aria-current="page">Overview</span><button onClick={() => navigate('apps')}>Packages</button><button onClick={() => navigate('debloat')}>Debloat</button><button onClick={() => navigate('operations')}>Operations</button><button onClick={() => navigate('logcat')}>Logs</button><button onClick={() => navigate('mirror')}>Device Controls</button></div>
      <section className="overview-lower">
        <div className="instrument-panel"><h2><ShieldCheck size={21} className="text-emerald-400"/> Device status</h2><dl className="detail-list"><div><dt>ADB connection</dt><dd className={isReady ? 'text-emerald-400' : ''}>{isReady ? 'Connected' : 'Unavailable'}</dd></div><div><dt>Battery health</dt><dd>{telemetry?.batteryHealth ?? 'Unavailable'}</dd></div><div><dt>Device response</dt><dd>{telemetryQuery.isError ? 'Unavailable' : telemetry ? 'Telemetry received' : 'Waiting'}</dd></div><div><dt>Storage health</dt><dd>Unavailable</dd></div><div><dt>Connected devices</dt><dd>{readyCount} / {devices.length}</dd></div></dl></div>
        <div className="instrument-panel"><h2><History size={21}/> Recent Operations <button onClick={() => navigate('operations')}>View all</button></h2>{ledger.isError ? <p className="empty-note">Operation history unavailable</p> : recentOperations.length ? <div className="operation-list">{recentOperations.map(item => <div key={item.id}><Archive size={17}/><span>{item.kind}<small>{item.outcome}</small></span><time>{new Date(item.startedAt).toLocaleDateString()}</time></div>)}</div> : <p className="empty-note">{ledger.isPending ? 'Loading operations...' : 'No recorded operations for this device.'}</p>}</div>
        <div className="instrument-panel"><h2><Monitor size={21}/> System</h2><dl className="detail-list"><div><dt>Android version</dt><dd>{activeDevice?.androidVersion ?? 'Unavailable'}</dd></div><div><dt>Build number</dt><dd>{info?.buildId ?? 'Unavailable'}</dd></div><div><dt>Display</dt><dd>{activeWidth && activeHeight ? activeWidth + ' \u00d7 ' + activeHeight : 'Unavailable'}</dd></div><div><dt>Density</dt><dd>{activeDpi ? activeDpi + ' dpi' : 'Unavailable'}</dd></div><div><dt>Storage</dt><dd>Unavailable</dd></div></dl></div>
      </section>
      <div className="overview-footer flex items-center justify-between"><span>{telemetryQuery.isError ? 'Telemetry unavailable' : isReady && telemetryQuery.dataUpdatedAt ? 'Last observed ' + new Date(telemetryQuery.dataUpdatedAt).toLocaleTimeString() : 'Waiting for device telemetry'}</span><Button size="xs" variant="ghost" disabled={!isReady || telemetryQuery.isFetching} onClick={() => void telemetryQuery.refetch()}><RefreshCw size={13}/> Refresh Telemetry</Button></div>

      </>}
      {initialView !== 'controls' && <h1>{initialView === 'devices' ? 'Devices' : 'Screen Mirror & Controls'}</h1>}
      {initialView !== 'controls' && <>
      {/* Power & Display Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-workspace-card px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold text-slate-500">Power &amp; Display:</span>
          <Button size="xs" disabled={!isReady} onClick={() => void handlePower('wake')}>
            <Sun className="h-3.5 w-3.5 text-amber-500" />
            Wake
          </Button>
          <Button size="xs" disabled={!isReady} onClick={() => void handlePower('sleep')}>
            <Moon className="h-3.5 w-3.5 text-sky-500" />
            Sleep
          </Button>
          <Button size="xs" disabled={!isReady} onClick={() => void handlePower('power')}>
            <Power className="h-3.5 w-3.5 text-emerald-500" />
            Power
          </Button>
          <div className="mx-1 h-5 w-px bg-slate-200" />
          <Button size="xs" disabled={!isReady} onClick={() => void handleReboot('normal')}>
            <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
            Reboot
          </Button>
          <Button size="xs" disabled={!isReady} onClick={() => void handleReboot('recovery')}>
            Recovery
          </Button>
          <Button size="xs" disabled={!isReady} onClick={() => void handleReboot('bootloader')}>
            Bootloader
          </Button>
          <div className="mx-1 h-5 w-px bg-slate-200" />
          <Button size="xs" disabled={!isReady} onClick={openDisplayEditor}>
            <Sliders className="h-3.5 w-3.5 text-[#e83d50]" />
            Display ({activeWidth && activeHeight ? `${activeWidth}×${activeHeight}` : '—'})
          </Button>
          <Button size="xs" disabled={!isReady} onClick={() => setProcOpen(true)}>
            <Activity className="h-3.5 w-3.5 text-pink-500" />
            Process Manager
          </Button>
        </div>

        {isReady && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => void telemetryQuery.refetch()}
            disabled={telemetryQuery.isFetching}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${telemetryQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh Telemetry
          </Button>
        )}
      </div>

      {/* View Switcher Tabs + Content */}
      <div>
        <div className="mb-3 flex items-center gap-6 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setViewMode('controls')}
            className={cn(
              'flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors cursor-pointer',
              viewMode === 'controls'
                ? 'border-[#e83d50] text-[#e83d50]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            )}
          >
            <Smartphone className="h-3.5 w-3.5" />
            Device Controls
          </button>
          <button
            type="button"
            onClick={() => setViewMode('presets')}
            className={cn(
              'flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors cursor-pointer',
              viewMode === 'presets'
                ? 'border-[#e83d50] text-[#e83d50]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            )}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Presets
          </button>
          <button
            type="button"
            onClick={() => setViewMode('devices')}
            className={cn(
              'flex items-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors cursor-pointer',
              viewMode === 'devices'
                ? 'border-[#e83d50] text-[#e83d50]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            )}
          >
            <Table2 className="h-3.5 w-3.5" />
            Devices ({filteredDevices.length})
          </button>
        </div>

        {viewMode === 'controls' ? (
          <DeviceControlsHub
            device={activeDevice}
            isReady={isReady}
            onOpenDisplayEditor={openDisplayEditor}
            onReboot={handleReboot}
          />
        ) : viewMode === 'presets' ? (
          <ScrcpyPresetsCard deviceId={activeDevice?.id ?? null} isReady={isReady} />
        ) : (
          <div className="overflow-auto rounded-lg border border-slate-200 bg-workspace-card shadow-2xs">
            <div className="flex gap-2 p-3">{(['all', 'usb', 'tcpip'] as const).map(filter => <Button key={filter} variant={connFilter === filter ? 'primary' : 'outline'} onClick={() => setConnFilter(filter)}>{filter === 'all' ? 'All devices' : filter.toUpperCase()}</Button>)}</div>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-500">
                  <th className="px-4 py-3">Device</th>
                  <th className="px-4 py-3">Serial / Endpoint</th>
                  <th className="px-4 py-3">Transport</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Model / Android</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDevices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      <Smartphone className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                      No devices match this filter. Connect via USB or click + Connect.
                    </td>
                  </tr>
                ) : (
                  filteredDevices.map((dev) => {
                    const selected = dev.id === activeDeviceId
                    return (
                      <tr
                        key={dev.id}
                        className={cn(
                          'transition-colors hover:bg-slate-50',
                          selected && 'bg-emerald-50/30'
                        )}
                      >
                        <td className="px-4 py-3 font-semibold text-slate-900">{dev.label}</td>
                        <td className="px-4 py-3 font-mono text-slate-600">{dev.id}</td>
                        <td className="px-4 py-3">
                          <Badge tone={dev.connectionType === 'tcpip' ? 'cyan' : 'emerald'}>
                            {dev.connectionType === 'tcpip' ? (
                              <Wifi className="h-3 w-3" />
                            ) : (
                              <Usb className="h-3 w-3" />
                            )}
                            {dev.connectionType.toUpperCase()}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={
                              dev.isConnected && dev.status === 'device'
                                ? 'emerald'
                                : dev.status === 'unauthorized'
                                  ? 'amber'
                                  : 'neutral'
                            }
                          >
                            {dev.isConnected ? dev.status : 'offline'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-500">
                          {dev.model ?? '—'} {dev.androidVersion ? `• Android ${dev.androidVersion}` : ''}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            size="xs"
                            variant={selected ? 'primary' : 'outline'}
                            onClick={() => setActiveDeviceId(dev.id)}
                          >
                            {selected ? 'Active' : 'Select'}
                          </Button>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      </>}
      {/* Display Override Modal */}
      <Modal
        open={editOpen}
        onOpenChange={setEditOpen}
        title="Display Resolution & Density"
        description="Apply temporary wm size / wm density overrides or reset to physical defaults."
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Width (px)</label>
              <Input
                type="number"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
                placeholder="1080"
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Height (px)</label>
              <Input
                type="number"
                value={height}
                onChange={(e) => setHeight(e.target.value)}
                placeholder="2400"
                className="font-mono"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Density (DPI)</label>
            <Input
              type="number"
              value={density}
              onChange={(e) => setDensity(e.target.value)}
              placeholder="420"
              className="font-mono"
            />
          </div>
          <div className="flex items-center justify-between pt-2">
            <Button variant="outline" disabled={savingDisplay} onClick={() => void handleResetDisplay()}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Physical
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" disabled={savingDisplay} onClick={() => void handleApplyDisplay()}>
                {savingDisplay ? 'Applying...' : 'Apply'}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <BloatwareWizardModal
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        deviceId={activeDevice?.id ?? null}
        isReady={isReady}
      />

      <ProcessManagerModal
        open={procOpen}
        onOpenChange={setProcOpen}
        deviceId={activeDevice?.id ?? null}
        isReady={isReady}
      />
    </div>
  )
}
