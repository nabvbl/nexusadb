import { useState } from 'react'
import { Activity, ClipboardList, Terminal, Zap } from 'lucide-react'
import { useDeviceStore } from '@/store/useDeviceStore'
import { AuditLogPanel } from '@/components/terminal/AuditLogPanel'
import { LogcatViewer } from '@/components/terminal/LogcatViewer'
import { MacroDeck } from '@/components/terminal/MacroDeck'
import { XtermShell } from '@/components/terminal/XtermShell'

type ConsoleTab = 'shell' | 'logcat' | 'macros' | 'audit'

export function Console({ initialTab = 'shell' }: { initialTab?: ConsoleTab }) {
  const devices = useDeviceStore((s) => s.devices)
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)
  const [tab, setTab] = useState<ConsoleTab>(initialTab)

  const activeDevice = devices.find((d) => d.id === activeDeviceId)
  const isReady = Boolean(activeDevice && activeDevice.isConnected && activeDevice.status === 'device')

  const tabs: Array<{ id: ConsoleTab; label: string; icon: typeof Terminal }> = [
    { id: 'shell', label: 'Interactive Shell', icon: Terminal },
    { id: 'logcat', label: 'Live Logcat', icon: Activity },
    { id: 'macros', label: 'Macro Deck', icon: Zap },
    { id: 'audit', label: 'Audit Log', icon: ClipboardList }
  ]

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{initialTab === 'logcat' ? 'Logcat' : initialTab === 'macros' ? 'Automation' : 'Diagnostics'}</h1>
          <p className="mt-1 text-xs text-slate-500">
            Embedded ADB shell, live logcat stream, reusable macros, and audit trail.
          </p>
        </div>

        <div className="flex rounded-lg border border-slate-200 bg-workspace-card p-1 shadow-2xs">
          {tabs.map((t) => {
            const Icon = t.icon
            const active = tab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#e83d50] text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {tab === 'shell' && <XtermShell key={activeDeviceId} deviceId={activeDeviceId} isReady={isReady} />}
        {tab === 'logcat' && <LogcatViewer key={activeDeviceId} deviceId={activeDeviceId} isReady={isReady} />}
        {tab === 'macros' && <MacroDeck deviceId={activeDeviceId} isReady={isReady} />}
        {tab === 'audit' && <AuditLogPanel />}
      </div>
    </div>
  )
}
