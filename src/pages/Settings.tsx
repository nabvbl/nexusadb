import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FolderSearch, RefreshCw, Save, XCircle } from 'lucide-react'
import { type AppSettings, type BinariesStatus, IPC_CHANNELS, type UadSyncStatus } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'

export function Settings() {
  const queryClient = useQueryClient()
  const pushToast = useDeviceStore((s) => s.pushToast)

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => ipcInvoke<AppSettings>(IPC_CHANNELS.SETTINGS_GET)
  })

  const binariesQuery = useQuery({
    queryKey: ['binaries'],
    queryFn: () => ipcInvoke<BinariesStatus>(IPC_CHANNELS.BINARIES_CHECK)
  })

  const uadQuery = useQuery({
    queryKey: ['uad-status'],
    queryFn: () => ipcInvoke<UadSyncStatus>(IPC_CHANNELS.UAD_STATUS)
  })

  const [adbPath, setAdbPath] = useState('')
  const [scrcpyPath, setScrcpyPath] = useState('')
  const [uadListUrl, setUadListUrl] = useState('')
  const [telemetryIntervalMs, setTelemetryIntervalMs] = useState('4000')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (settingsQuery.data) {
      setAdbPath(settingsQuery.data.adbPath)
      setScrcpyPath(settingsQuery.data.scrcpyPath)
      setUadListUrl(settingsQuery.data.uadListUrl)
      setTelemetryIntervalMs(String(settingsQuery.data.telemetryIntervalMs))
    }
  }, [settingsQuery.data])

  const pickBinary = async (target: 'adb' | 'scrcpy') => {
    const res = await ipcInvoke<{ path: string | null }>(IPC_CHANNELS.BINARIES_PICK)
    if (res.path) {
      if (target === 'adb') setAdbPath(res.path)
      else setScrcpyPath(res.path)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await ipcInvoke<AppSettings>(IPC_CHANNELS.SETTINGS_UPDATE, {
        adbPath: adbPath.trim(),
        scrcpyPath: scrcpyPath.trim(),
        uadListUrl: uadListUrl.trim(),
        telemetryIntervalMs: Number(telemetryIntervalMs) || 4000
      })
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
      await queryClient.invalidateQueries({ queryKey: ['binaries'] })
      pushToast({ title: 'Settings Saved', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Save Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setSaving(false)
    }
  }

  const bin = binariesQuery.data

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Settings</h1>
        <p className="mt-1 text-xs text-slate-500">
          Configure external <code className="font-mono">adb</code> / <code className="font-mono">scrcpy</code>{' '}
          executables, telemetry cadence, and UAD-ng intelligence feed.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>External Binaries Health</CardTitle>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void queryClient.invalidateQueries({ queryKey: ['binaries'] })}
            >
              <RefreshCw className="h-3 w-3" />
              Re-check
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">ADB Executable</span>
                {bin?.adbFound ? (
                  <Badge tone="emerald">
                    <CheckCircle2 className="h-3 w-3" /> Detected
                  </Badge>
                ) : (
                  <Badge tone="rose">
                    <XCircle className="h-3 w-3" /> Missing
                  </Badge>
                )}
              </div>
              <div className="mt-1.5 truncate font-mono text-[11px] text-slate-600">
                {bin?.adbPath ?? 'Checking...'}
              </div>
              {bin?.adbVersion && (
                <div className="mt-1 font-mono text-[11px] text-slate-400">{bin.adbVersion}</div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">scrcpy Executable</span>
                {bin?.scrcpyFound ? (
                  <Badge tone="emerald">
                    <CheckCircle2 className="h-3 w-3" /> Detected
                  </Badge>
                ) : (
                  <Badge tone="amber">
                    <XCircle className="h-3 w-3" /> Not Found
                  </Badge>
                )}
              </div>
              <div className="mt-1.5 truncate font-mono text-[11px] text-slate-600">
                {bin?.scrcpyPath ?? 'Checking...'}
              </div>
              {bin?.scrcpyVersion && (
                <div className="mt-1 font-mono text-[11px] text-slate-400">{bin.scrcpyVersion}</div>
              )}
            </div>

            {uadQuery.data && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">UAD-ng Local Cache</span>
                  <Badge tone="cyan">{uadQuery.data.totalPackages} packages</Badge>
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Last synced: {uadQuery.data.lastSyncedAt ?? 'Never'}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Paths &amp; Preferences</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-slate-600">Custom ADB Path (leave blank for PATH auto-detect)</label>
              <div className="flex gap-2">
                <Input
                  value={adbPath}
                  onChange={(e) => setAdbPath(e.target.value)}
                  placeholder="Auto-detect from PATH"
                  className="font-mono"
                />
                <Button variant="outline" onClick={() => void pickBinary('adb')}>
                  <FolderSearch className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">
                Custom scrcpy Path (leave blank for PATH auto-detect)
              </label>
              <div className="flex gap-2">
                <Input
                  value={scrcpyPath}
                  onChange={(e) => setScrcpyPath(e.target.value)}
                  placeholder="Auto-detect from PATH"
                  className="font-mono"
                />
                <Button variant="outline" onClick={() => void pickBinary('scrcpy')}>
                  <FolderSearch className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">UAD-ng Catalog JSON URL</label>
              <Input
                value={uadListUrl}
                onChange={(e) => setUadListUrl(e.target.value)}
                className="font-mono"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-600">Telemetry Polling Interval (ms)</label>
              <Input
                type="number"
                min={1500}
                max={60000}
                value={telemetryIntervalMs}
                onChange={(e) => setTelemetryIntervalMs(e.target.value)}
                className="font-mono"
              />
            </div>

            <div className="flex justify-end pt-2">
              <Button variant="primary" disabled={saving} onClick={() => void handleSave()}>
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save Settings'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
