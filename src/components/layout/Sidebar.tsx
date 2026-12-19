import { Camera, FolderOpen, LayoutDashboard, Package, Settings, Terminal, ShieldCheck, Smartphone, MonitorPlay, Trash2, History, Zap, Activity } from 'lucide-react'
import mark from '@/assets/nexus-mark.svg'
import { type NavPage, useDeviceStore } from '@/store/useDeviceStore'

const sections: { title: string; items: { id: NavPage; label: string; icon: typeof LayoutDashboard }[] }[] = [
  { title: 'Device workspace', items: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'devices', label: 'Devices', icon: Smartphone },
    { id: 'apps', label: 'Packages', icon: Package },
    { id: 'debloat', label: 'Debloat', icon: Trash2 },
    { id: 'files', label: 'File Manager', icon: FolderOpen },
    { id: 'mirror', label: 'Screen Mirror', icon: MonitorPlay },
    { id: 'operations', label: 'Operations', icon: History },
    { id: 'intelligence', label: 'Intelligence', icon: ShieldCheck },
    { id: 'snapshots', label: 'Snapshots', icon: Camera }
  ] },
  { title: 'Workbench', items: [
    { id: 'console', label: 'Diagnostics', icon: Terminal },
    { id: 'logcat', label: 'Logcat', icon: Activity },
    { id: 'automation', label: 'Automation', icon: Zap },
    { id: 'settings', label: 'Settings', icon: Settings }
  ] }
]

export function Sidebar() {
  const activePage = useDeviceStore(s => s.activePage)
  const page = activePage === 'install' ? 'apps' : activePage
  const select = useDeviceStore(s => s.setActivePage)
  const devices = useDeviceStore(s => s.devices)
  const current = useDeviceStore(s => s.activeDeviceId)
  const setDevice = useDeviceStore(s => s.setActiveDeviceId)
  const running = useDeviceStore(s => s.adbServerRunning)
  const batch = useDeviceStore(s => s.batchQueue.length)
  return <aside className="workbench-rail select-none">
    <div className="rail-brand"><img className="brand-symbol" src={mark} alt=""/><div>NexusADB<small>Android workbench</small></div></div>
    <div className="rail-section-label">Connected devices <span>{devices.length}</span></div>
    <div className="rail-devices">{devices.length === 0 && <p>No devices connected</p>}{devices.map(device =>
      <button key={device.id} className={'rail-device ' + (current === device.id ? 'selected' : '')} onClick={() => setDevice(device.id)}>
        <Smartphone size={18}/><span>{device.label}<small>{device.status === 'device' && device.isConnected ? 'Connected' : device.status}</small></span><i className={device.status === 'device' && device.isConnected ? 'online' : ''}/>
      </button>)}</div>
    <nav>{sections.map(section => <div key={section.title}><div className="rail-section-label">{section.title}</div>{section.items.map(item =>
      <button key={item.id} aria-current={page === item.id ? 'page' : undefined} data-page={item.id} className={'rail-link ' + (page === item.id ? 'selected' : '')} onClick={() => select(item.id)}><item.icon size={17}/><span>{item.label}</span>{item.id === 'apps' && batch > 0 && <b>{batch}</b>}</button>)}</div>)}</nav>
    <div className="rail-foot"><i className={running ? 'online' : ''}/>{running ? 'ADB server available' : 'ADB server unavailable'}</div>
  </aside>
}
