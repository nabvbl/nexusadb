import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Download, Search, Trash2 } from 'lucide-react'
import { type ActionLogRecord, IPC_CHANNELS } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'

export function AuditLogPanel() {
  const queryClient = useQueryClient()
  const pushToast = useDeviceStore((s) => s.pushToast)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ok' | 'error'>('ALL')

  const logsQuery = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => ipcInvoke<ActionLogRecord[]>(IPC_CHANNELS.LOGS_LIST)
  })

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (logsQuery.data ?? []).filter((l) => {
      if (statusFilter !== 'ALL' && l.status !== statusFilter) return false
      if (q) {
        const hit =
          l.command.toLowerCase().includes(q) ||
          (l.output ?? '').toLowerCase().includes(q) ||
          (l.deviceId ?? '').toLowerCase().includes(q)
        if (!hit) return false
      }
      return true
    })
  }, [logsQuery.data, search, statusFilter])

  const handleExport = async (format: 'json' | 'csv') => {
    let content = ''
    if (format === 'json') {
      content = JSON.stringify(filtered, null, 2)
    } else {
      const escape = (v: string) => `"${v.replace(/"/g, '""')}"`
      const lines = ['id,createdAt,deviceId,status,command,output']
      for (const r of filtered) {
        lines.push(
          [
            String(r.id),
            escape(r.createdAt),
            escape(r.deviceId ?? ''),
            escape(r.status),
            escape(r.command),
            escape(r.output ?? '')
          ].join(',')
        )
      }
      content = lines.join('\n')
    }
    const res = await ipcInvoke<{ saved: boolean; path: string | null }>(
      IPC_CHANNELS.LOGS_EXPORT,
      { format, content }
    )
    if (res.saved && res.path) {
      pushToast({ title: `Exported ${format.toUpperCase()}`, description: res.path, variant: 'success' })
    }
  }

  const handleClear = async () => {
    await ipcInvoke(IPC_CHANNELS.LOGS_CLEAR)
    await queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
    pushToast({ title: 'Audit logs cleared', variant: 'info' })
  }

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search command, output, device..."
              className="pl-8 font-mono"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ok' | 'error')}
            className="h-8 rounded-md border border-slate-200 bg-workspace-card px-2 text-xs text-slate-700 focus:border-[#e83d50] focus:outline-none"
          >
            <option value="ALL">All Status</option>
            <option value="ok">OK</option>
            <option value="error">Error</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <Button size="xs" variant="outline" onClick={() => void handleExport('json')}>
            <Download className="h-3 w-3" />
            JSON
          </Button>
          <Button size="xs" variant="outline" onClick={() => void handleExport('csv')}>
            <Download className="h-3 w-3" />
            CSV
          </Button>
          <Button size="xs" variant="ghost" onClick={() => void handleClear()}>
            <Trash2 className="h-3 w-3" />
            Clear
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-slate-200 bg-workspace-card shadow-2xs">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">No audit log entries.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((log) => (
              <div key={log.id} className="flex items-start justify-between gap-3 p-3 text-xs hover:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Badge tone={log.status === 'ok' ? 'emerald' : 'rose'}>{log.status}</Badge>
                    <span className="font-mono text-[11px] text-slate-400">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                    {log.deviceId && (
                      <span className="font-mono text-[11px] text-slate-400">{log.deviceId}</span>
                    )}
                  </div>
                  <div className="mt-1 truncate font-mono font-medium text-slate-900">{log.command}</div>
                  {log.output && (
                    <div className="mt-0.5 line-clamp-2 font-mono text-[11px] text-slate-500">
                      {log.output}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  title="Copy command & output"
                  onClick={() => {
                    void navigator.clipboard.writeText(`${log.command}\n${log.output ?? ''}`)
                    pushToast({ title: 'Copied to clipboard', variant: 'info' })
                  }}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
