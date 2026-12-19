import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type Socket } from 'node:net'
import { Adb } from '@devicefarmer/adbkit'
import { openDeviceTracker, type DeviceObservation } from '../electron/main/adb/tracker'
import { DeviceRegistry } from '../electron/main/adb/registry'

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const frame = (body: string) => Buffer.byteLength(body).toString(16).padStart(4, '0') + body
const sockets = new Set<Socket>()
let closeServer: (() => Promise<void>) | undefined
async function fixture(onRequest: (socket: Socket) => void) {
  const server = createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.once('data', () => onRequest(socket))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  closeServer = () => new Promise(resolve => server.close(() => resolve()))
  return (server.address() as { port: number }).port
}
afterEach(async () => {
  for (const socket of sockets) socket.destroy()
  await closeServer?.()
  closeServer = undefined
})

describe('ADB tracking regression', () => {
  it('reproduces an idle adbkit tracker timing out despite an unchanged server snapshot', async () => {
    const port = await fixture(socket => socket.write('OKAY' + frame('fixture\tdevice\n')))
    const client = Adb.createClient({ host: '127.0.0.1', port, timeout: 40 })
    const tracker = await client.trackDevices()
    const error = new Promise<Error>(resolve => tracker.once('error', resolve))
    expect((await error).message).toMatch(/timeout/i)
  })

  it('survives idle periods, reconciles complete fragmented snapshots and reports actual closure once', async () => {
    let peer!: Socket
    const port = await fixture(socket => {
      peer = socket
      socket.write('OK')
      setTimeout(() => socket.write('AY' + frame('fixture\tdevice\n')), 5)
    })
    const registry = new DeviceRegistry()
    const updates: DeviceObservation[][] = []
    const failures: string[] = []
    let first!: () => void
    const initial = new Promise<void>(resolve => { first = resolve })
    const stop = openDeviceTracker(port, devices => {
      updates.push(devices)
      registry.reconcile(devices)
      first()
    }, reason => failures.push(reason), 100)
    try {
      await initial
      const generation = registry.get('fixture')!.generation
      await delay(180)
      expect(failures).toEqual([])
      expect(updates).toHaveLength(1)
      peer.write(frame('fixture\tdevice\n') + frame('fixture\toffline\n') + frame(''))
      await delay(30)
      expect(updates.map(list => list[0]?.type)).toEqual(['device', 'device', 'offline', undefined])
      expect(registry.get('fixture')).toBeUndefined()
      peer.write(frame('fixture\tdevice\n'))
      await delay(30)
      expect(registry.get('fixture')!.generation).not.toBe(generation)
      peer.destroy()
      await delay(30)
      expect(failures).toEqual(['socket-closed'])
    } finally { stop() }
  })

  it('bounds an incomplete initial handshake', async () => {
    const port = await fixture(() => undefined)
    const reason = await new Promise<string>(resolve => openDeviceTracker(port, () => undefined, resolve, 40))
    expect(reason).toBe('startup-timeout')
  })
})
