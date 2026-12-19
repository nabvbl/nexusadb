import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Command, MonitorPlay, Power, RefreshCw, Smartphone, Zap } from 'lucide-react'
import {
  IPC_CHANNELS,
  type MacroRecord,
  type ScrcpyPreset
} from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { type NavPage, useDeviceStore } from '@/store/useDeviceStore'
import { Modal } from '@/components/ui/Modal'

interface PaletteItem {
  id: string
  group: string
  label: string
  hint?: string
  icon: typeof Command
  run: () => void | Promise<void>
}

export function CommandPalette() {
  const open = useDeviceStore((s) => s.commandPaletteOpen)
  const setOpen = useDeviceStore((s) => s.setCommandPaletteOpen)
  const setActivePage = useDeviceStore((s) => s.setActivePage)
  const devices = useDeviceStore((s) => s.devices)
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)
  const setActiveDeviceId = useDeviceStore((s) => s.setActiveDeviceId)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const [query, setQuery] = useState('')

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(!open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen])

  const presetsQuery = useQuery({
    queryKey: ['scrcpy-presets'],
    queryFn: () => ipcInvoke<ScrcpyPreset[]>(IPC_CHANNELS.SCRCPY_LIST_PRESETS),
    enabled: open
  })

  const macrosQuery = useQuery({
    queryKey: ['macros'],
    queryFn: () => ipcInvoke<MacroRecord[]>(IPC_CHANNELS.MACROS_LIST),
    enabled: open
  })

  const activeDevice = devices.find((d) => d.id === activeDeviceId)
  const isReady = Boolean(activeDevice && activeDevice.isConnected && activeDevice.status === 'device')

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = []

    const pages: Array<{ id: NavPage; label: string }> = [
      { id: 'dashboard', label: 'Go to Dashboard' },
      { id: 'apps', label: 'Go to Packages' },
      { id: 'debloat', label: 'Go to Debloat' },
      { id: 'devices', label: 'Go to Devices' },
      { id: 'mirror', label: 'Go to Screen Mirror' },
      { id: 'operations', label: 'Go to Operations' },
      { id: 'intelligence', label: 'Go to Device Intelligence' },
      { id: 'logcat', label: 'Go to Logcat' },
      { id: 'automation', label: 'Go to Automation' },
      { id: 'snapshots', label: 'Go to Snapshots & Rollback' },
      { id: 'files', label: 'Go to Remote File Explorer' },
      { id: 'console', label: 'Go to Console & Logcat' },
      { id: 'settings', label: 'Go to Settings' }
    ]
    for (const p of pages) {
      list.push({
        id: `nav-${p.id}`,
        group: 'Navigation',
        label: p.label,
        icon: Command,
        run: () => setActivePage(p.id)
      })
    }

    for (const d of devices) {
      list.push({
        id: `dev-${d.id}`,
        group: 'Switch Device',
        label: d.label,
        hint: `${d.id} (${d.isConnected ? d.status : 'offline'})`,
        icon: Smartphone,
        run: () => setActiveDeviceId(d.id)
      })
    }

    if (isReady && activeDeviceId) {
      list.push(
        {
          id: 'pwr-wake',
          group: 'Power',
          label: 'Wake Device Screen',
          icon: Power,
          run: () => ipcInvoke(IPC_CHANNELS.ADB_POWER, { deviceId: activeDeviceId, action: 'wake' })
        },
        {
          id: 'pwr-sleep',
          group: 'Power',
          label: 'Sleep Device Screen',
          icon: Power,
          run: () => ipcInvoke(IPC_CHANNELS.ADB_POWER, { deviceId: activeDeviceId, action: 'sleep' })
        }
      )

      for (const preset of presetsQuery.data ?? []) {
        list.push({
          id: `scrcpy-${preset.id}`,
          group: 'Launch scrcpy',
          label: `scrcpy: ${preset.name}`,
          hint: preset.bitRate ?? undefined,
          icon: MonitorPlay,
          run: async () => {
            await ipcInvoke(IPC_CHANNELS.SCRCPY_LAUNCH, {
              deviceId: activeDeviceId,
              presetId: preset.id
            })
            pushToast({ title: 'scrcpy launched', description: preset.name, variant: 'success' })
          }
        })
      }

      for (const macro of macrosQuery.data ?? []) {
        list.push({
          id: `macro-${macro.id}`,
          group: 'Run Macro',
          label: macro.name,
          hint: macro.command,
          icon: Zap,
          run: async () => {
            await ipcInvoke(IPC_CHANNELS.ADB_RUN_SHELL, {
              deviceId: activeDeviceId,
              command: macro.command
            })
            pushToast({ title: `Executed: ${macro.name}`, variant: 'success' })
          }
        })
      }
    }

    list.push({
      id: 'sync-uad',
      group: 'Intelligence',
      label: 'Sync UAD-ng Debloat Catalog',
      icon: RefreshCw,
      run: async () => {
        const res = await ipcInvoke<{ totalPackages: number }>(IPC_CHANNELS.UAD_SYNC)
        pushToast({
          title: 'UAD-ng Synced',
          description: `${res.totalPackages} packages`,
          variant: 'success'
        })
      }
    })

    return list
  }, [
    devices,
    isReady,
    activeDeviceId,
    presetsQuery.data,
    macrosQuery.data,
    setActivePage,
    setActiveDeviceId,
    pushToast
  ])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.hint ?? '').toLowerCase().includes(q)
    )
  }, [items, query])

  const executeItem = async (item: PaletteItem) => {
    setOpen(false)
    setQuery('')
    try {
      await item.run()
    } catch (err) {
      pushToast({
        title: 'Command failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  return (
    <Modal open={open} onOpenChange={setOpen} title="Command Palette" className="max-w-xl p-3">
      <div className="space-y-2">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Type a command, page, device, preset, or macro..."
          className="h-9 w-full rounded-md border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#e83d50] focus:bg-workspace-card focus:outline-none"
        />

        <div className="max-h-80 space-y-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No matching commands.</div>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void executeItem(item)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs hover:bg-slate-100 cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[#e83d50]" />
                    <span className="truncate font-medium text-slate-800">{item.label}</span>
                    {item.hint && (
                      <span className="truncate font-mono text-[11px] text-slate-400">
                        {item.hint}
                      </span>
                    )}
                  </div>
                  <span className="ml-2 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {item.group}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </div>
    </Modal>
  )
}
