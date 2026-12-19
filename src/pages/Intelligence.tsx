import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ShieldCheck, RefreshCw, Radio, History } from 'lucide-react'
import { IPC_CHANNELS } from '@shared/types'
import { ipcInvoke } from '@/lib/ipc'
import { useDeviceStore } from '@/store/useDeviceStore'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'

type Report = { capturedAt: string; checks: { label: string; value: string | null }[]; capabilities: { label: string; status: string }[] }
type Operation = { id: string; deviceId: string; kind: string; startedAt: string; outcome: string; detail: string | null }

export function Intelligence({ operationsOnly = false }: { operationsOnly?: boolean }) {
  const fleet = useDeviceStore(s => s.devices)
  const deviceId = useDeviceStore(s => s.activeDeviceId)
  const device = useDeviceStore(s => s.devices.find(d => d.id === deviceId))
  const ready = device?.isConnected && device.status === 'device'
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [code, setCode] = useState('')
  const [pairing, setPairing] = useState(false)
  const [pairStatus, setPairStatus] = useState('')
  const report = useQuery({ queryKey: ['security', deviceId, device?.connectionGeneration], queryFn: () => ipcInvoke<Report>(IPC_CHANNELS.ADB_SECURITY_INSPECT, deviceId), enabled: false })
  const ledger = useQuery({ queryKey: ['operation-ledger'], queryFn: () => ipcInvoke<Operation[]>(IPC_CHANNELS.OPERATIONS_LIST), refetchInterval: 4000 })
  async function pair() {
    setPairing(true)
    setPairStatus('')
    try {
      await ipcInvoke(IPC_CHANNELS.ADB_PAIR, { host, port: Number(port), code })
      setPairStatus('Paired. Connect using the separate wireless debugging connection port.')
    } catch (error) { setPairStatus(String(error)) }
    finally { setCode(''); setPairing(false) }
  }
  return <section className="space-y-5">
    <div><h1 className="text-2xl font-semibold">{operationsOnly ? 'Operations' : 'Device intelligence'}</h1><p className="text-sm text-slate-500">Security inspection, wireless pairing and operation history.</p></div>
    {!operationsOnly && <>
    <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
      <Card><CardHeader><CardTitle><ShieldCheck className="inline mr-2 h-4 w-4"/>Android Security Inspector</CardTitle><Button size="xs" disabled={!ready || report.isFetching} onClick={() => void report.refetch()}><RefreshCw className="h-3 w-3"/> Inspect</Button></CardHeader>
        <CardContent>{!ready ? <p>Connect an authorized Android device.</p> : report.isFetching ? <p>Collecting device evidence…</p> : report.error ? <p className="text-red-700">{String(report.error)}</p> : report.data ? <><p className="text-xs text-slate-500 mb-3">Observed {new Date(report.data.capturedAt).toLocaleString()}</p><dl className="divide-y divide-slate-200">{report.data.checks.map(check => <div key={check.label} className="grid grid-cols-[140px_1fr] gap-3 py-2 text-sm"><dt className="font-medium">{check.label}</dt><dd className="whitespace-pre-wrap break-all text-slate-600">{check.value ?? 'Unavailable'}</dd></div>)}</dl><h3 className="mt-4 font-semibold">Observed capabilities</h3><dl className="divide-y divide-slate-200">{report.data.capabilities.map(item => <div key={item.label} className="grid grid-cols-[180px_1fr] gap-3 py-2 text-sm"><dt>{item.label}</dt><dd>{item.status}</dd></div>)}</dl></> : <p>Run a read-only inspection to collect device properties.</p>}</CardContent>
      </Card>
      <Card><CardHeader><CardTitle><Radio className="inline mr-2 h-4 w-4"/>Wireless debugging pairing</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm text-slate-600">On Android 11 or later, open Developer options → Wireless debugging → Pair device with pairing code.</p><label className="block text-xs">IP address<Input value={host} onChange={e => setHost(e.target.value)} placeholder="Device IP"/></label><label className="block text-xs">Pairing port<Input value={port} onChange={e => setPort(e.target.value)} inputMode="numeric"/></label><label className="block text-xs">Six-digit pairing code<Input type="password" value={code} onChange={e => setCode(e.target.value)} maxLength={6}/></label><Button disabled={pairing || !host || !port || !/^\d{6}$/.test(code)} onClick={() => void pair()}>Pair device</Button>{pairStatus && <p role="status" className="text-sm">{pairStatus}</p>}</CardContent></Card>
    </div>
    <Card><CardHeader><CardTitle>Connection and device comparison</CardTitle></CardHeader><CardContent className="overflow-auto">
      <table className="w-full text-left text-sm"><thead><tr className="border-b"><th>Device</th><th>Transport</th><th>Android</th><th>Connection</th></tr></thead><tbody>{fleet.map(item => <tr key={item.id} className="border-b border-slate-100"><td className="py-2">{item.label}</td><td>{item.connectionType}</td><td>{item.androidVersion ?? 'Unavailable'}</td><td>{item.isConnected ? item.status : 'Saved / disconnected'}</td></tr>)}</tbody></table>
      <p className="mt-3 text-xs text-slate-600">Unauthorized: unlock the device and accept the debugging prompt. Offline: reconnect the cable or wireless endpoint. Missing tools: open Settings to select trusted executables.</p>
    </CardContent></Card>
    </>}
    <Card><CardHeader><CardTitle><History className="inline mr-2 h-4 w-4"/>Change ledger</CardTitle></CardHeader><CardContent className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-slate-500"><th>Time</th><th>Device</th><th>Operation</th><th>Outcome</th></tr></thead><tbody>{ledger.data?.map(item => <tr key={item.id} className="border-b border-slate-100"><td className="py-2">{new Date(item.startedAt).toLocaleString()}</td><td>{item.deviceId}</td><td>{item.kind}</td><td>{item.outcome} {item.detail}</td></tr>)}</tbody></table>{ledger.error ? <p>{String(ledger.error)}</p> : !ledger.data?.length && <p className="py-5 text-slate-500">No recorded operations yet.</p>}</CardContent></Card>
  </section>
}
