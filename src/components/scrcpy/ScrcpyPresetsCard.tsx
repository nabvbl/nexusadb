import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Edit2, MonitorPlay, Plus, Square, Trash2 } from 'lucide-react'
import { IPC_CHANNELS, type ScrcpyPreset } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'

interface ScrcpyPresetsCardProps {
  deviceId: string | null
  isReady: boolean
}

export function ScrcpyPresetsCard({ deviceId, isReady }: ScrcpyPresetsCardProps) {
  const queryClient = useQueryClient()
  const scrcpyStatuses = useDeviceStore((s) => s.scrcpyStatuses)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const presetsQuery = useQuery({
    queryKey: ['scrcpy-presets'],
    queryFn: () => ipcInvoke<ScrcpyPreset[]>(IPC_CHANNELS.SCRCPY_LIST_PRESETS)
  })

  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | undefined>(undefined)
  const [name, setName] = useState('')
  const [maxSize, setMaxSize] = useState('')
  const [bitRate, setBitRate] = useState('8M')
  const [maxFps, setMaxFps] = useState('60')
  const [turnScreenOff, setTurnScreenOff] = useState(false)
  const [stayAwake, setStayAwake] = useState(true)
  const [extraFlags, setExtraFlags] = useState('')
  const [saving, setSaving] = useState(false)

  const activeStatus = deviceId ? scrcpyStatuses[deviceId] : undefined

  const openCreate = () => {
    setEditingId(undefined)
    setName('')
    setMaxSize('')
    setBitRate('8M')
    setMaxFps('60')
    setTurnScreenOff(false)
    setStayAwake(true)
    setExtraFlags('')
    setModalOpen(true)
  }

  const openEdit = (preset: ScrcpyPreset) => {
    setEditingId(preset.id)
    setName(preset.name)
    setMaxSize(preset.maxSize ? String(preset.maxSize) : '')
    setBitRate(preset.bitRate ?? '')
    setMaxFps(preset.maxFps ? String(preset.maxFps) : '')
    setTurnScreenOff(preset.turnScreenOff)
    setStayAwake(preset.stayAwake)
    setExtraFlags(preset.extraFlags ?? '')
    setModalOpen(true)
  }

  const handleSave = async () => {
    if (!name.trim()) return
    setSaving(true)
    try {
      await ipcInvoke(IPC_CHANNELS.SCRCPY_SAVE_PRESET, {
        id: editingId,
        name: name.trim(),
        maxSize: maxSize.trim() ? Number(maxSize) : null,
        bitRate: bitRate.trim() || null,
        maxFps: maxFps.trim() ? Number(maxFps) : null,
        turnScreenOff,
        stayAwake,
        extraFlags: extraFlags.trim() || null
      })
      await queryClient.invalidateQueries({ queryKey: ['scrcpy-presets'] })
      setModalOpen(false)
      pushToast({ title: 'scrcpy preset saved', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Save preset failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await ipcInvoke(IPC_CHANNELS.SCRCPY_DELETE_PRESET, id)
      await queryClient.invalidateQueries({ queryKey: ['scrcpy-presets'] })
      pushToast({ title: 'Preset deleted', variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleLaunch = async (presetId: string) => {
    if (!deviceId) return
    try {
      await ipcInvoke(IPC_CHANNELS.SCRCPY_LAUNCH, { deviceId, presetId })
      pushToast({ title: 'scrcpy launched', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Failed to launch scrcpy',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleStop = async () => {
    if (!deviceId) return
    try {
      await ipcInvoke(IPC_CHANNELS.SCRCPY_STOP, deviceId)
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
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5">
            <MonitorPlay className="h-4 w-4 text-[#e83d50]" />
            scrcpy Mirroring Presets
          </CardTitle>
          <Button size="xs" variant="outline" onClick={openCreate}>
            <Plus className="h-3 w-3" />
            New Preset
          </Button>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {(presetsQuery.data ?? []).map((preset) => {
              const isRunningThis =
                Boolean(activeStatus?.running) && activeStatus?.presetId === preset.id
              return (
                <div
                  key={preset.id}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900">{preset.name}</div>
                      {isRunningThis && <Badge tone="emerald">Running</Badge>}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px] text-slate-600">
                      <span className="rounded border border-slate-200 bg-workspace-card px-1.5 py-0.5">
                        {preset.maxSize ? `-m ${preset.maxSize}` : 'native res'}
                      </span>
                      {preset.bitRate && (
                        <span className="rounded border border-slate-200 bg-workspace-card px-1.5 py-0.5">
                          -b {preset.bitRate}
                        </span>
                      )}
                      {preset.maxFps && (
                        <span className="rounded border border-slate-200 bg-workspace-card px-1.5 py-0.5">
                          {preset.maxFps} fps
                        </span>
                      )}
                      {preset.turnScreenOff && (
                        <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-amber-700">
                          screen-off
                        </span>
                      )}
                      {preset.stayAwake && (
                        <span className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-sky-700">
                          stay-awake
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-2.5">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(preset)}
                        className="rounded p-1 text-slate-400 hover:bg-workspace-card hover:text-slate-800 cursor-pointer"
                        title="Edit preset"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(preset.id)}
                        className="rounded p-1 text-slate-400 hover:bg-workspace-card hover:text-rose-600 cursor-pointer"
                        title="Delete preset"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {isRunningThis ? (
                      <Button size="xs" variant="danger" onClick={() => void handleStop()}>
                        <Square className="h-3 w-3 fill-current" />
                        Stop
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="primary"
                        disabled={!isReady}
                        onClick={() => void handleLaunch(preset.id)}
                      >
                        <MonitorPlay className="h-3 w-3" />
                        Launch
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingId ? 'Edit scrcpy Preset' : 'Create scrcpy Preset'}
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">Preset Name</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="High Quality USB"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">Max Size (-m)</label>
              <Input
                type="number"
                value={maxSize}
                onChange={(e) => setMaxSize(e.target.value)}
                placeholder="e.g. 1280"
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">Bitrate (-b)</label>
              <Input
                value={bitRate}
                onChange={(e) => setBitRate(e.target.value)}
                placeholder="8M"
                className="font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">Max FPS</label>
              <Input
                type="number"
                value={maxFps}
                onChange={(e) => setMaxFps(e.target.value)}
                placeholder="60"
                className="font-mono"
              />
            </div>
          </div>

          <div className="flex gap-6 pt-1">
            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={turnScreenOff}
                onChange={(e) => setTurnScreenOff(e.target.checked)}
                className="accent-[#e83d50]"
              />
              Turn screen off (-S)
            </label>
            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={stayAwake}
                onChange={(e) => setStayAwake(e.target.checked)}
                className="accent-[#e83d50]"
              />
              Stay awake (-w)
            </label>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-600">Extra Flags (optional)</label>
            <Input
              value={extraFlags}
              onChange={(e) => setExtraFlags(e.target.value)}
              placeholder="--no-audio --always-on-top"
              className="font-mono"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={saving || !name.trim()} onClick={() => void handleSave()}>
              {saving ? 'Saving...' : 'Save Preset'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
