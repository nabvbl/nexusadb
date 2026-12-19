import { useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { IPC_CHANNELS, type ScrcpyStatus, type TrackedDevice } from '@shared/types'
import { ipcInvoke, ipcSubscribe } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { CommandPalette } from '@/components/common/CommandPalette'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { Sidebar } from '@/components/layout/Sidebar'
import { StatusBanners } from '@/components/layout/StatusBanners'
import { TopBar } from '@/components/layout/TopBar'
import { ToastContainer } from '@/components/ui/ToastContainer'
import { AppManager } from '@/pages/AppManager'
import { Console } from '@/pages/Console'
import { Intelligence } from '@/pages/Intelligence'
import { Dashboard } from '@/pages/Dashboard'
import { FileExplorer } from '@/pages/FileExplorer'
import { Settings } from '@/pages/Settings'
import { Snapshots } from '@/pages/Snapshots'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false
    }
  }
})

function StatusBar() {
  const devices = useDeviceStore(s => s.devices)
  const running = useDeviceStore(s => s.adbServerRunning)
  const selected = useDeviceStore(s => s.batchQueue.length)
  const active = devices.filter(d => d.isConnected && d.status === 'device').length
  return <footer className="desktop-status"><span><i className={running ? 'online' : ''}/>{running ? 'ADB server available' : 'ADB unavailable'}</span><span>{active} device{active === 1 ? '' : 's'} connected</span><span className="ml-auto">{selected} packages selected</span></footer>
}

function NexusShell() {
  const scope = useDeviceStore(s => { const d = s.devices.find(item => item.id === s.activeDeviceId); return (d?.id ?? '') + ':' + (d?.connectionGeneration ?? '') })
  const activePage = useDeviceStore((s) => s.activePage)
  const setDevicesState = useDeviceStore((s) => s.setDevicesState)
  const setScrcpyStatus = useDeviceStore((s) => s.setScrcpyStatus)
  const setAllScrcpyStatuses = useDeviceStore((s) => s.setAllScrcpyStatuses)

  useEffect(() => {
    let receivedDevices = false
    let receivedScrcpy = false
    let disposed = false
    void ipcInvoke<{ devices: TrackedDevice[]; serverRunning: boolean }>(
      IPC_CHANNELS.ADB_LIST_DEVICES
    ).then((res) => {
      if (!disposed && !receivedDevices) setDevicesState(res.devices, res.serverRunning)
    }).catch(() => undefined)

    void ipcInvoke<ScrcpyStatus[]>(IPC_CHANNELS.SCRCPY_STATUS_ALL)
      .then((list) => { if (!disposed && !receivedScrcpy) setAllScrcpyStatuses(list) })
      .catch(() => undefined)

    const unsubDevices = ipcSubscribe<{ devices: TrackedDevice[]; serverRunning: boolean }>(
      IPC_CHANNELS.DEVICES_CHANGED,
      (payload) => { receivedDevices = true; setDevicesState(payload.devices, payload.serverRunning) }
    )

    const unsubScrcpy = ipcSubscribe<ScrcpyStatus>(IPC_CHANNELS.SCRCPY_STATUS, (status) => {
      receivedScrcpy = true
      setScrcpyStatus(status)
    })

    return () => {
      disposed = true
      unsubDevices()
      unsubScrcpy()
    }
  }, [setDevicesState, setScrcpyStatus, setAllScrcpyStatuses])

  const renderPage = () => {
    switch (activePage) {
      case 'intelligence': return <Intelligence />
      case 'operations': return <Intelligence operationsOnly />
      case 'devices': return <Dashboard key={'devices:' + scope} initialView="devices" />
      case 'mirror': return <Dashboard key={'mirror:' + scope} initialView="presets" />
      case 'install': return <AppManager key={'install:' + scope} initialInstall />
      case 'debloat': return <AppManager key={'debloat:' + scope} cleanup />
      case 'logcat': return <Console key={'logcat:' + scope} initialTab="logcat" />
      case 'automation': return <Console key={'automation:' + scope} initialTab="macros" />
      case 'dashboard':
        return <Dashboard key={scope} />
      case 'apps':
        return <AppManager key={scope} />
      case 'snapshots':
        return <Snapshots key={scope} />
      case 'files':
        return <FileExplorer key={scope} />
      case 'console':
        return <Console key={scope} />
      case 'settings':
        return <Settings />
      default:
        return <Dashboard key={scope} />
    }
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-workspace-bg text-slate-900">
      <Sidebar />
      <div className="workbench-content flex min-w-0 flex-1 flex-col">
        <TopBar />
        <StatusBanners />
        <main className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{renderPage()}</main>
        <StatusBar />
      </div>
      <CommandPalette />
      <ToastContainer />
    </div>
  )
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <NexusShell />
      </QueryClientProvider>
    </ErrorBoundary>
  )
}
