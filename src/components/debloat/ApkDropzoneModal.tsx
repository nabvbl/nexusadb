import { useState } from 'react'
import { FileArchive, ShieldCheck, Upload } from 'lucide-react'
import { type ApkInspectResult, IPC_CHANNELS } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'

interface ApkDropzoneModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  deviceId: string | null
  isReady: boolean
  onInstalled: () => void
}

export function ApkDropzoneModal({
  open,
  onOpenChange,
  deviceId,
  isReady,
  onInstalled
}: ApkDropzoneModalProps) {
  const pushToast = useDeviceStore((s) => s.pushToast)
  const [inspecting, setInspecting] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [apkInfo, setApkInfo] = useState<ApkInspectResult | null>(null)
  const [dragOver, setDragOver] = useState(false)

  const inspectPath = async (filePath: string) => {
    setInspecting(true)
    try {
      const info = await ipcInvoke<ApkInspectResult>(IPC_CHANNELS.APK_INSPECT, filePath)
      setApkInfo(info)
    } catch (err) {
      pushToast({
        title: 'APK Inspection Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setInspecting(false)
    }
  }

  const handleBrowse = async () => {
    const res = await ipcInvoke<{ path: string | null }>(IPC_CHANNELS.APK_PICK_FILE)
    if (res.path) {
      await inspectPath(res.path)
    }
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(false)
    await handleBrowse()
  }

  const handleInstall = async () => {
    if (!deviceId || !apkInfo) return
    setInstalling(true)
    try {
      await ipcInvoke(IPC_CHANNELS.APK_INSTALL, {
        deviceId,
        filePath: apkInfo.filePath
      })
      pushToast({
        title: 'APK Installed',
        description: apkInfo.packageName,
        variant: 'success'
      })
      setApkInfo(null)
      onOpenChange(false)
      onInstalled()
    } catch (err) {
      pushToast({
        title: 'APK Install Failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'error'
      })
    } finally {
      setInstalling(false)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="APK Inspector & Sideloader"
      description="Inspect AndroidManifest metadata and permissions before installing."
      className="max-w-xl"
    >
      <div className="space-y-4 text-xs">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => void handleDrop(e)}
          className={`flex flex-col items-center justify-center rounded-lg border border-dashed p-6 text-center transition-colors ${
            dragOver
              ? 'border-[#e83d50] bg-emerald-50/60'
              : 'border-slate-300 bg-slate-50/70'
          }`}
        >
          <FileArchive className="mb-2 h-7 w-7 text-[#e83d50]" />
          <div className="font-medium text-slate-800">
            {inspecting ? 'Parsing APK manifest...' : 'Select an APK file to inspect'}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Parsed locally with @devicefarmer/adbkit-apkreader
          </p>
          <Button size="xs" variant="outline" className="mt-3" onClick={() => void handleBrowse()}>
            Browse APK File
          </Button>
        </div>

        {apkInfo && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono text-sm font-semibold text-slate-900">
                  {apkInfo.packageName}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Version: <span className="font-mono">{apkInfo.versionName ?? '—'}</span> (code{' '}
                  <span className="font-mono">{apkInfo.versionCode ?? '—'}</span>)
                </div>
              </div>
              <div className="flex gap-1.5">
                {apkInfo.minSdkVersion && (
                  <Badge tone="neutral">minSDK {apkInfo.minSdkVersion}</Badge>
                )}
                {apkInfo.targetSdkVersion && (
                  <Badge tone="cyan">targetSDK {apkInfo.targetSdkVersion}</Badge>
                )}
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Requested Permissions ({apkInfo.permissions.length})
              </div>
              {apkInfo.permissions.length === 0 ? (
                <div className="text-[11px] text-slate-400">No permissions declared.</div>
              ) : (
                <div className="max-h-36 overflow-y-auto rounded-md border border-slate-200 bg-workspace-card p-2 font-mono text-[10px] text-slate-700">
                  {apkInfo.permissions.map((perm) => (
                    <div key={perm} className="truncate py-0.5">
                      {perm}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            variant="primary"
            disabled={!apkInfo || !isReady || installing}
            onClick={() => void handleInstall()}
          >
            <Upload className="h-3.5 w-3.5" />
            {installing ? 'Installing...' : 'Install to Device'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
