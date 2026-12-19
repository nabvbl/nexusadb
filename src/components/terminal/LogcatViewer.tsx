import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Download, Pause, Play, Search, Trash2 } from 'lucide-react'
import { IPC_CHANNELS, type LogcatEntry, type LogcatLevel } from '@shared/types'
import { ipcInvoke, ipcSubscribe } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'

const MAX_LOG_BUFFER = 5000

const LEVEL_COLORS: Record<LogcatLevel, string> = {
  V: 'text-zinc-500',
  D: 'text-cyan-400',
  I: 'text-emerald-400',
  W: 'text-amber-400',
  E: 'text-rose-400',
  F: 'text-rose-300 font-bold'
}

interface LogcatViewerProps {
  deviceId: string | null
  isReady: boolean
}

export function LogcatViewer({ deviceId, isReady }: LogcatViewerProps) {
  const pushToast = useDeviceStore((s) => s.pushToast)
  const [entries, setEntries] = useState<LogcatEntry[]>([])
  const [streaming, setStreaming] = useState(false)
  const [paused, setPaused] = useState(false)
  const [levelFilter, setLevelFilter] = useState<string>('ALL')
  const [search, setSearch] = useState('')
  const pausedRef = useRef(false)
  pausedRef.current = paused

  useEffect(() => {
    const unsub = ipcSubscribe<LogcatEntry[]>(IPC_CHANNELS.LOGCAT_BATCH, (batch) => {
      if (pausedRef.current) return
      setEntries((prev) => {
        const merged = prev.concat(batch)
        return merged.length > MAX_LOG_BUFFER ? merged.slice(merged.length - MAX_LOG_BUFFER) : merged
      })
    })
    return () => {
      unsub()
      void ipcInvoke(IPC_CHANNELS.LOGCAT_STOP)
    }
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return entries.filter((e) => {
      if (levelFilter !== 'ALL' && e.level !== levelFilter) return false
      if (q) {
        const hit =
          e.tag.toLowerCase().includes(q) ||
          e.message.toLowerCase().includes(q) ||
          String(e.pid).includes(q)
        if (!hit) return false
      }
      return true
    })
  }, [entries, levelFilter, search])

  const scrollRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 22,
    overscan: 20
  })

  const handleStart = async () => {
    if (!deviceId) return
    try {
      await ipcInvoke(IPC_CHANNELS.LOGCAT_START, deviceId)
      setStreaming(true)
      setPaused(false)
    } catch (err) {
      pushToast({
        title: 'Logcat failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleStop = async () => {
    await ipcInvoke(IPC_CHANNELS.LOGCAT_STOP)
    setStreaming(false)
  }

  const handleClear = async () => {
    setEntries([])
    if (deviceId && isReady) {
      await ipcInvoke(IPC_CHANNELS.LOGCAT_CLEAR, deviceId).catch(() => undefined)
    }
  }

  const handleExport = async () => {
    const content = filtered
      .map((e) => `${e.timestamp} ${e.pid}/${e.tid} ${e.level}/${e.tag}: ${e.message}`)
      .join('\n')
    const res = await ipcInvoke<{ saved: boolean; path: string | null }>(
      IPC_CHANNELS.LOGCAT_EXPORT,
      { content }
    )
    if (res.saved && res.path) {
      pushToast({ title: 'Logcat Exported', description: res.path, variant: 'success' })
    }
  }

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter tag, PID, or message..."
              className="pl-8 font-mono"
            />
          </div>
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="h-8 rounded-md border border-slate-200 bg-workspace-card px-2 text-xs text-slate-700 focus:border-[#e83d50] focus:outline-none"
          >
            <option value="ALL">All Levels</option>
            <option value="V">Verbose (V)</option>
            <option value="D">Debug (D)</option>
            <option value="I">Info (I)</option>
            <option value="W">Warn (W)</option>
            <option value="E">Error (E)</option>
            <option value="F">Fatal (F)</option>
          </select>
          <span className="font-mono text-[11px] text-zinc-500">
            {filtered.length} / {entries.length} lines
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!streaming ? (
            <Button size="xs" variant="primary" disabled={!isReady} onClick={() => void handleStart()}>
              <Play className="h-3 w-3" />
              Start Stream
            </Button>
          ) : (
            <>
              <Button size="xs" variant="outline" onClick={() => setPaused((p) => !p)}>
                {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                {paused ? 'Resume' : 'Pause'}
              </Button>
              <Button size="xs" variant="danger" onClick={() => void handleStop()}>
                Stop
              </Button>
            </>
          )}
          <Button size="xs" variant="ghost" onClick={() => void handleClear()}>
            <Trash2 className="h-3 w-3" />
            Clear
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={filtered.length === 0}
            onClick={() => void handleExport()}
          >
            <Download className="h-3 w-3" />
            Export
          </Button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto rounded-md border border-[#1e252b] bg-[#050507] p-2 font-mono text-[11px]"
      >
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-zinc-500">
            {streaming ? 'Waiting for logcat entries...' : 'Click Start Stream to tail device logcat.'}
          </div>
        ) : (
          <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
            {virtualizer.getVirtualItems().map((vRow) => {
              const e = filtered[vRow.index]
              return (
                <div
                  key={e.id}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${vRow.size}px`,
                    transform: `translateY(${vRow.start}px)`
                  }}
                  className="flex items-center gap-2 whitespace-nowrap border-b border-[#0d1115] px-1 hover:bg-[#0b1015]"
                >
                  <span className="w-20 shrink-0 text-zinc-500">{e.timestamp}</span>
                  <span className="w-14 shrink-0 text-zinc-500">{e.pid}</span>
                  <span className={`w-4 shrink-0 ${LEVEL_COLORS[e.level]}`}>{e.level}</span>
                  <span className="w-36 shrink-0 truncate text-zinc-300">{e.tag}</span>
                  <span className={`min-w-0 flex-1 truncate ${LEVEL_COLORS[e.level]}`}>
                    {e.message}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
