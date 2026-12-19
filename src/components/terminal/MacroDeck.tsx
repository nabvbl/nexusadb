import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Edit2, Play, Plus, Trash2 } from 'lucide-react'
import { IPC_CHANNELS, type MacroRecord } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'

interface MacroDeckProps {
  deviceId: string | null
  isReady: boolean
}

export function MacroDeck({ deviceId, isReady }: MacroDeckProps) {
  const queryClient = useQueryClient()
  const pushToast = useDeviceStore((s) => s.pushToast)

  const macrosQuery = useQuery({
    queryKey: ['macros'],
    queryFn: () => ipcInvoke<MacroRecord[]>(IPC_CHANNELS.MACROS_LIST)
  })

  const [lastOutput, setLastOutput] = useState<{ cmd: string; output: string } | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | undefined>(undefined)
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  const [category, setCategory] = useState('general')
  const [hotkey, setHotkey] = useState('')

  const openCreate = () => {
    setEditingId(undefined)
    setName('')
    setCommand('')
    setCategory('general')
    setHotkey('')
    setModalOpen(true)
  }

  const openEdit = (m: MacroRecord) => {
    setEditingId(m.id)
    setName(m.name)
    setCommand(m.command)
    setCategory(m.category)
    setHotkey(m.hotkey ?? '')
    setModalOpen(true)
  }

  const handleSave = async () => {
    if (!name.trim() || !command.trim()) return
    try {
      await ipcInvoke(IPC_CHANNELS.MACROS_SAVE, {
        id: editingId,
        name: name.trim(),
        command: command.trim(),
        category: category.trim() || 'general',
        hotkey: hotkey.trim() || null
      })
      setModalOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['macros'] })
      pushToast({ title: 'Macro saved', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Save macro failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleDelete = async (id: string) => {
    await ipcInvoke(IPC_CHANNELS.MACROS_DELETE, id)
    await queryClient.invalidateQueries({ queryKey: ['macros'] })
  }

  const handleRun = async (m: MacroRecord) => {
    if (!deviceId) return
    try {
      const res = await ipcInvoke<{ output: string }>(IPC_CHANNELS.ADB_RUN_SHELL, {
        deviceId,
        command: m.command
      })
      setLastOutput({ cmd: m.command, output: res.output || '(no output)' })
      pushToast({ title: `Executed: ${m.name}`, variant: 'success' })
    } catch (err) {
      pushToast({
        title: `Macro failed: ${m.name}`,
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="text-xs text-slate-500">
          One-click ADB shell macros persisted locally in SQLite.
        </div>
        <Button size="xs" variant="primary" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />
          New Macro
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 overflow-y-auto md:grid-cols-2 lg:grid-cols-3">
        {(macrosQuery.data ?? []).map((m) => (
          <div
            key={m.id}
            className="flex flex-col justify-between rounded-lg border border-slate-200 bg-workspace-card p-3.5 shadow-2xs"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">{m.name}</span>
                <Badge tone="neutral">{m.category}</Badge>
              </div>
              <pre className="mt-2 overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-[#e83d50]">
                {m.command}
              </pre>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(m)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(m.id)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <Button
                size="xs"
                variant="primary"
                disabled={!isReady}
                onClick={() => void handleRun(m)}
              >
                <Play className="h-3 w-3" />
                Run
              </Button>
            </div>
          </div>
        ))}
      </div>

      {lastOutput && (
        <div className="rounded-lg border border-slate-200 bg-workspace-card p-3 shadow-2xs">
          <div className="mb-1 font-mono text-[11px] font-semibold text-[#e83d50]">$ {lastOutput.cmd}</div>
          <pre className="max-h-36 overflow-auto font-mono text-[11px] text-slate-700">
            {lastOutput.output}
          </pre>
        </div>
      )}

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingId ? 'Edit Shell Macro' : 'Create Shell Macro'}
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">Name</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Battery Info" />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">ADB Shell Command</label>
            <Input
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="dumpsys battery"
              className="font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">Category</label>
              <Input value={category} onChange={(e) => setCategory(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">Hotkey (optional)</label>
              <Input
                value={hotkey}
                onChange={(e) => setHotkey(e.target.value)}
                placeholder="Ctrl+Shift+B"
                className="font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void handleSave()}>
              Save Macro
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
