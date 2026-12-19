import { useState } from 'react'
import { BatteryCharging, Cpu, Monitor, RotateCcw, Sliders } from 'lucide-react'
import { type DeviceTelemetry, IPC_CHANNELS } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'

interface TelemetryGridProps {
  deviceId: string
  isReady: boolean
  telemetry: DeviceTelemetry | undefined
  loading: boolean
  onRefresh: () => void
}

export function TelemetryGrid({
  deviceId,
  isReady,
  telemetry,
  loading,
  onRefresh
}: TelemetryGridProps) {
  const pushToast = useDeviceStore((s) => s.pushToast)
  const [editOpen, setEditOpen] = useState(false)
  const [width, setWidth] = useState('')
  const [height, setHeight] = useState('')
  const [density, setDensity] = useState('')
  const [saving, setSaving] = useState(false)

  const openEditor = () => {
    setWidth(String(telemetry?.overrideWidth ?? telemetry?.screenWidth ?? ''))
    setHeight(String(telemetry?.overrideHeight ?? telemetry?.screenHeight ?? ''))
    setDensity(String(telemetry?.overrideDensityDpi ?? telemetry?.densityDpi ?? ''))
    setEditOpen(true)
  }

  const handleApplyDisplay = async () => {
    setSaving(true)
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_SET_DISPLAY, {
        deviceId,
        width: width ? Number(width) : null,
        height: height ? Number(height) : null,
        density: density ? Number(density) : null
      })
      setEditOpen(false)
      onRefresh()
      pushToast({ title: 'Display settings applied', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Display update failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setSaving(false)
    }
  }

  const handleResetDisplay = async () => {
    setSaving(true)
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_RESET_DISPLAY, deviceId)
      onRefresh()
      pushToast({ title: 'Display reset to physical defaults', variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Display reset failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setSaving(false)
    }
  }

  const batteryPct = telemetry?.batteryLevel ?? 0
  const memPct = telemetry?.memUsedPercent ?? 0
  const activeWidth = telemetry?.overrideWidth ?? telemetry?.screenWidth
  const activeHeight = telemetry?.overrideHeight ?? telemetry?.screenHeight
  const activeDpi = telemetry?.overrideDensityDpi ?? telemetry?.densityDpi
  const hasOverride = Boolean(
    telemetry?.overrideWidth || telemetry?.overrideHeight || telemetry?.overrideDensityDpi
  )

  return (
    <>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <BatteryCharging className="h-3.5 w-3.5 text-emerald-400" />
              Battery &amp; Thermal
            </CardTitle>
            <Badge tone={telemetry?.batteryStatus === 'Charging' ? 'emerald' : 'neutral'}>
              {telemetry?.batteryStatus ?? (loading ? 'Loading' : '—')}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-semibold text-zinc-100">
                {telemetry?.batteryLevel !== null && telemetry?.batteryLevel !== undefined
                  ? `${telemetry.batteryLevel}%`
                  : '—'}
              </span>
              <span className="font-mono text-zinc-400">
                {telemetry?.batteryTempC !== null && telemetry?.batteryTempC !== undefined
                  ? `${telemetry.batteryTempC.toFixed(1)} °C`
                  : '—'}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded bg-[#141c22]">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${Math.min(100, Math.max(0, batteryPct))}%` }}
              />
            </div>
            <div className="flex justify-between font-mono text-[11px] text-zinc-500">
              <span>Voltage: {telemetry?.batteryVoltageMv ? `${telemetry.batteryVoltageMv} mV` : '—'}</span>
              <span>Health: {telemetry?.batteryHealth ?? '—'}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5 text-cyan-400" />
              System Memory
            </CardTitle>
            <span className="font-mono text-[11px] text-zinc-400">
              {telemetry?.memUsedPercent !== null && telemetry?.memUsedPercent !== undefined
                ? `${telemetry.memUsedPercent}%`
                : '—'}
            </span>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-semibold text-zinc-100">
                {telemetry?.memUsedMb !== null && telemetry?.memUsedMb !== undefined
                  ? `${telemetry.memUsedMb} MB`
                  : '—'}
              </span>
              <span className="font-mono text-zinc-400">
                / {telemetry?.memTotalMb ? `${telemetry.memTotalMb} MB` : '—'}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded bg-[#141c22]">
              <div
                className="h-full bg-cyan-500 transition-all"
                style={{ width: `${Math.min(100, Math.max(0, memPct))}%` }}
              />
            </div>
            <div className="flex justify-between font-mono text-[11px] text-zinc-500">
              <span>
                Available: {telemetry?.memAvailableMb ? `${telemetry.memAvailableMb} MB` : '—'}
              </span>
              <span>/proc/meminfo</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Monitor className="h-3.5 w-3.5 text-cyan-400" />
              Display &amp; DPI
            </CardTitle>
            {hasOverride && <Badge tone="amber">Override</Badge>}
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-xl font-semibold text-zinc-100">
                {activeWidth && activeHeight ? `${activeWidth}×${activeHeight}` : '—'}
              </span>
              <span className="font-mono text-sm text-cyan-300">
                {activeDpi ? `${activeDpi} dpi` : '—'}
              </span>
            </div>
            <div className="font-mono text-[11px] text-zinc-500">
              Physical:{' '}
              {telemetry?.screenWidth && telemetry?.screenHeight
                ? `${telemetry.screenWidth}×${telemetry.screenHeight}`
                : '—'}{' '}
              @ {telemetry?.densityDpi ? `${telemetry.densityDpi} dpi` : '—'}
            </div>
            <div className="flex gap-2 pt-0.5">
              <Button size="xs" variant="outline" disabled={!isReady} onClick={openEditor}>
                <Sliders className="h-3 w-3" />
                Override
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={!isReady || !hasOverride || saving}
                onClick={() => void handleResetDisplay()}
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Modal
        open={editOpen}
        onOpenChange={setEditOpen}
        title="Override Display Resolution & DPI"
        description="Applies wm size and wm density immediately. Use Reset to restore physical defaults."
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-zinc-400">Width (px)</label>
              <Input
                type="number"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-zinc-400">Height (px)</label>
              <Input
                type="number"
                value={height}
                onChange={(e) => setHeight(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-zinc-400">Density (DPI)</label>
            <Input
              type="number"
              value={density}
              onChange={(e) => setDensity(e.target.value)}
              className="font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button variant="cyan" disabled={saving} onClick={() => void handleApplyDisplay()}>
              {saving ? 'Applying...' : 'Apply Override'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
