import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ChevronRight,
  Download,
  File,
  Folder,
  FolderPlus,
  RefreshCw,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import {
  type FileTransferProgress,
  IPC_CHANNELS,
  type RemoteFileEntry
} from '@shared/types'
import { ipcInvoke, ipcSubscribe } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function FileExplorer() {
  const queryClient = useQueryClient()
  const devices = useDeviceStore((s) => s.devices)
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)
  const pushToast = useDeviceStore((s) => s.pushToast)

  const activeDevice = devices.find((d) => d.id === activeDeviceId)
  const isReady = Boolean(activeDevice && activeDevice.isConnected && activeDevice.status === 'device')

  const [currentPath, setCurrentPath] = useState('/sdcard')
  const [mkdirOpen, setMkdirOpen] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<RemoteFileEntry | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [transfers, setTransfers] = useState<Record<string, FileTransferProgress>>({})

  const filesQuery = useQuery({
    queryKey: ['files', activeDeviceId, currentPath, activeDevice?.connectionGeneration],
    queryFn: () =>
      ipcInvoke<RemoteFileEntry[]>(IPC_CHANNELS.FILES_LIST, {
        deviceId: activeDeviceId!,
        remotePath: currentPath
      }),
    enabled: Boolean(activeDeviceId && isReady)
  })

  useEffect(() => {
    const unsub = ipcSubscribe<FileTransferProgress>(IPC_CHANNELS.FILES_PROGRESS, (p) => {
      setTransfers((prev) => ({ ...prev, [p.transferId]: p }))
      if (p.status === 'completed' || p.status === 'cancelled' || p.status === 'error') {
        setTimeout(() => {
          setTransfers((prev) => {
            const next = { ...prev }
            delete next[p.transferId]
            return next
          })
        }, 3000)
      }
    })
    return () => unsub()
  }, [])

  const breadcrumbs = currentPath.split('/').filter(Boolean)

  const navigateToSegment = (idx: number) => {
    if (idx < 0) {
      setCurrentPath('/')
      return
    }
    setCurrentPath('/' + breadcrumbs.slice(0, idx + 1).join('/'))
  }

  const handleUploadPick = async () => {
    if (!activeDeviceId) return
    const picked = await ipcInvoke<{ paths: string[] }>(IPC_CHANNELS.FILES_PICK_UPLOAD)
    for (const localPath of picked.paths) {
      try {
        await ipcInvoke(IPC_CHANNELS.FILES_UPLOAD, {
          deviceId: activeDeviceId,
          localPath,
          remoteDir: currentPath
        })
        await queryClient.invalidateQueries({ queryKey: ['files', activeDeviceId, currentPath, activeDevice?.connectionGeneration] })
      } catch (err) {
        pushToast({
          title: 'Upload Failed',
          description: err instanceof Error ? err.message : String(err),
          variant: 'error'
        })
      }
    }
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(false)
    if (!activeDeviceId || !isReady) return
    const files = Array.from(e.dataTransfer.files) as Array<File & { path?: string }>
    for (const f of files) {
      if (!f.path) continue
      try {
        await ipcInvoke(IPC_CHANNELS.FILES_UPLOAD, {
          deviceId: activeDeviceId,
          localPath: f.path,
          remoteDir: currentPath
        })
      } catch (err) {
        pushToast({
          title: 'Upload Failed',
          description: err instanceof Error ? err.message : String(err),
          variant: 'error'
        })
      }
    }
    await queryClient.invalidateQueries({ queryKey: ['files', activeDeviceId, currentPath, activeDevice?.connectionGeneration] })
  }

  const handleDownload = async (entry: RemoteFileEntry) => {
    if (!activeDeviceId) return
    try {
      const res = await ipcInvoke<{ cancelled: boolean }>(IPC_CHANNELS.FILES_DOWNLOAD, {
        deviceId: activeDeviceId,
        remotePath: entry.path,
        sizeHint: entry.size
      })
      if (!res.cancelled) {
        pushToast({ title: 'Downloaded', description: entry.name, variant: 'success' })
      }
    } catch (err) {
      pushToast({
        title: 'Download Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleMkdir = async () => {
    if (!activeDeviceId || !newFolderName.trim()) return
    const target =
      currentPath === '/'
        ? `/${newFolderName.trim()}`
        : `${currentPath}/${newFolderName.trim()}`
    try {
      await ipcInvoke(IPC_CHANNELS.FILES_MKDIR, { deviceId: activeDeviceId, remotePath: target })
      setMkdirOpen(false)
      setNewFolderName('')
      await queryClient.invalidateQueries({ queryKey: ['files', activeDeviceId, currentPath, activeDevice?.connectionGeneration] })
      pushToast({ title: 'Folder created', variant: 'success' })
    } catch (err) {
      pushToast({
        title: 'Create folder failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const handleDelete = async () => {
    if (!activeDeviceId || !deleteTarget) return
    try {
      await ipcInvoke(IPC_CHANNELS.FILES_DELETE, {
        deviceId: activeDeviceId,
        remotePath: deleteTarget.path
      })
      setDeleteTarget(null)
      await queryClient.invalidateQueries({ queryKey: ['files', activeDeviceId, currentPath, activeDevice?.connectionGeneration] })
      pushToast({ title: 'Deleted', description: deleteTarget.name, variant: 'info' })
    } catch (err) {
      pushToast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    }
  }

  const activeTransferList = Object.values(transfers)

  return (
    <div
      className="flex h-full flex-col gap-3"
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => void handleDrop(e)}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">File Manager</h1>
          <p className="mt-1 text-xs text-slate-500">
            Browse and transfer files on your Android device.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!isReady}
            onClick={() => void filesQuery.refetch()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${filesQuery.isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!isReady}
            onClick={() => setMkdirOpen(true)}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            New Folder
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!isReady}
            onClick={() => void handleUploadPick()}
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Files
          </Button>
        </div>
      </div>

      {/* Breadcrumb bar */}
      <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-workspace-card px-3 py-2 font-mono text-xs shadow-2xs">
        <button
          type="button"
          onClick={() => navigateToSegment(-1)}
          className="rounded px-1.5 py-0.5 font-semibold text-[#e83d50] hover:bg-slate-100 cursor-pointer"
        >
          /
        </button>
        {breadcrumbs.map((seg, i) => (
          <div key={`${seg}-${i}`} className="flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
            <button
              type="button"
              onClick={() => navigateToSegment(i)}
              className="rounded px-1.5 py-0.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {seg}
            </button>
          </div>
        ))}
      </div>

      {/* Transfer queue bar */}
      {activeTransferList.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs">
          {activeTransferList.map((t) => {
            const pct =
              t.totalBytes > 0 ? Math.min(100, Math.round((t.bytesTransferred / t.totalBytes) * 100)) : 0
            return (
              <div key={t.transferId} className="flex items-center gap-3">
                <span className="font-mono text-[11px] font-semibold uppercase text-[#e83d50]">
                  {t.direction}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-slate-800">
                  {t.remotePath}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {formatBytes(t.bytesTransferred)}
                  {t.totalBytes > 0 ? ` / ${formatBytes(t.totalBytes)} (${pct}%)` : ''}
                </span>
                {t.status === 'running' && (
                  <button
                    type="button"
                    onClick={() => void ipcInvoke(IPC_CHANNELS.FILES_CANCEL, t.transferId)}
                    className="rounded p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Cancel transfer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Directory list */}
      <div className="file-workspace">
        <aside className="file-tree" aria-label="File locations">
          <h2>{activeDevice?.label ?? 'Device'}</h2>
          <button disabled={!isReady} aria-current={currentPath === '/sdcard' ? 'location' : undefined} onClick={() => setCurrentPath('/sdcard')}><Folder size={16}/> Internal storage</button>
          <button disabled={!isReady} aria-current={currentPath === '/' ? 'location' : undefined} onClick={() => setCurrentPath('/')}><Folder size={16}/> Root directory</button>
          <h3>Quick access</h3>
          {['Download','Pictures','Documents','DCIM','Music','Movies','Android'].map(name => <button key={name} disabled={!isReady} aria-current={currentPath === '/sdcard/' + name ? 'location' : undefined} onClick={() => setCurrentPath('/sdcard/' + name)}><Folder size={15}/>{name}</button>)}
        </aside>
      <Card
        className={`flex min-h-0 flex-1 flex-col overflow-hidden ${
          dragOver ? 'border-[#e83d50] ring-1 ring-[#e83d50]/40' : ''
        }`}
      >
        {!isReady ? (
          <div className="flex flex-1 items-center justify-center p-8 text-xs text-slate-400">
            Connect an authorized device to browse files.
          </div>
        ) : filesQuery.isError ? (
          <div className="flex flex-1 items-center justify-center p-8 text-xs text-rose-500">
            {(filesQuery.error as Error).message}
          </div>
        ) : filesQuery.isLoading ? (
          <div className="flex flex-1 items-center justify-center text-sm text-slate-500">Loading directory...</div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-2">Name</th>
                  <th className="w-28 px-4 py-2">Size</th>
                  <th className="w-44 px-4 py-2">Modified</th>
                  <th className="w-24 px-4 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {currentPath !== '/' && (
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-mono text-slate-500" colSpan={4}>
                      <button type="button" className="cursor-pointer" onClick={() => navigateToSegment(breadcrumbs.length - 2)}>.. (parent directory)</button>
                    </td>
                  </tr>
                )}
                {(filesQuery.data ?? []).map((entry) => (
                  <tr key={entry.path} className="hover:bg-slate-50">
                    <td className="px-4 py-2">
                      {entry.isDirectory ? (
                        <button
                          type="button"
                          onClick={() => setCurrentPath(entry.path)}
                          className="flex items-center gap-2 font-mono font-medium text-slate-800 hover:text-[#e83d50] cursor-pointer"
                        >
                          <Folder className="h-4 w-4 text-amber-400" />
                          {entry.name}
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 font-mono text-slate-700">
                          <File className="h-4 w-4 text-slate-400" />
                          {entry.name}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-500">
                      {entry.isDirectory ? '—' : formatBytes(entry.size)}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-400">
                      {new Date(entry.modifiedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        {!entry.isDirectory && (
                          <button
                            type="button"
                            title="Download"
                            onClick={() => void handleDownload(entry)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#e83d50] cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Delete"
                          onClick={() => setDeleteTarget(entry)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      </div>

      <Modal open={mkdirOpen} onOpenChange={setMkdirOpen} title="Create Remote Directory">
        <div className="space-y-3 text-xs">
          <Input
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="New folder name"
            className="font-mono"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMkdirOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void handleMkdir()}>
              Create
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title="Confirm Remote Delete"
        description={deleteTarget?.path}
      >
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">
            This will execute <code className="font-mono font-semibold text-rose-600">rm -rf</code> on the
            selected remote path.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void handleDelete()}>
              Delete Permanently
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
