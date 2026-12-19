import { Bell, Plus, Terminal, Smartphone } from 'lucide-react'
import { useDeviceStore } from '@/store/useDeviceStore'
import { DeviceSwitcher } from './DeviceSwitcher'
import { ScrcpyStatusPill } from './ScrcpyStatusPill'

export function TopBar() {
  const setCommandPaletteOpen = useDeviceStore((s) => s.setCommandPaletteOpen)
  const setConnectModalOpen = useDeviceStore((s) => s.setConnectModalOpen)
  const setActivePage = useDeviceStore((s) => s.setActivePage)
  const adbServerRunning = useDeviceStore((s) => s.adbServerRunning)
  const devices = useDeviceStore((s) => s.devices)
  const activeDeviceId = useDeviceStore((s) => s.activeDeviceId)

  const activePage = useDeviceStore(s => s.activePage)
  const titles = {dashboard:'Device Workspace',devices:'Devices',apps:'Packages',install:'Packages',debloat:'Debloat & Cleanup',files:'File Manager',mirror:'Screen Mirror',operations:'Operations',intelligence:'Device Intelligence',snapshots:'Snapshots',console:'Diagnostics',logcat:'Logcat',automation:'Automation',settings:'Settings'}
  const activeDevice = devices.find((d) => d.id === activeDeviceId)
  const hasAlert =
    !adbServerRunning ||
    (activeDevice && (activeDevice.status === 'unauthorized' || !activeDevice.isConnected))

  return (
    <header className="desktop-titlebar">
      <div className="titlebar-heading"><Smartphone size={17}/><span>{titles[activePage]}</span></div>
      <button type="button" className="caption-action" title="Find a command (Ctrl+K)" aria-label="Find a command" onClick={() => setCommandPaletteOpen(true)}><Terminal size={17}/></button>
      {/* Right Actions */}
      <div className="titlebar-actions">
        <ScrcpyStatusPill />

        <button
          type="button"
          title="Connect TCP/IP Device"
          onClick={() => setConnectModalOpen(true)}
          className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-workspace-card text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
        </button>

        <button
          type="button"
          title="Audit Log & Device Alerts"
          onClick={() => setActivePage('console')}
          className="relative flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
        >
          <Bell className="h-4 w-4" />
          {hasAlert && (
            <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-md bg-rose-500 ring-2 ring-workspace-card" />
          )}
        </button>

        <DeviceSwitcher />
      </div>
    </header>
  )
}
