import { connect } from 'node:net'

export interface DeviceObservation { id: string; type: string }

/** ADB sends complete snapshots only when the device list changes. An idle subscription is healthy. */
export function openDeviceTracker(
  port: number,
  onSnapshot: (devices: DeviceObservation[]) => void,
  onFailure: (reason: string) => void,
  startupTimeoutMs = 15000
): () => void {
  const socket = connect({ host: '127.0.0.1', port })
  let pending = Buffer.alloc(0)
  let acknowledged = false
  let stopped = false
  const startup = setTimeout(() => fail('startup-timeout'), startupTimeoutMs)
  function stop() {
    stopped = true
    clearTimeout(startup)
    socket.destroy()
  }
  function fail(reason: string) {
    if (stopped) return
    stop()
    onFailure(reason)
  }
  socket.setKeepAlive(true, 15000)
  socket.on('connect', () => socket.write('0012host:track-devices'))
  socket.on('error', (error: NodeJS.ErrnoException) => fail(error.code ?? 'socket-error'))
  socket.on('close', () => fail('socket-closed'))
  socket.on('data', chunk => {
    if (stopped) return
    pending = Buffer.concat([pending, chunk])
    if (!acknowledged) {
      if (pending.length < 4) return
      if (pending.subarray(0, 4).toString('ascii') !== 'OKAY') return fail('protocol-rejected')
      pending = pending.subarray(4)
      acknowledged = true
    }
    while (pending.length >= 4) {
      const header = pending.subarray(0, 4).toString('ascii')
      if (!/^[0-9a-f]{4}$/i.test(header)) return fail('invalid-frame-length')
      const length = parseInt(header, 16)
      if (pending.length < 4 + length) return
      const body = pending.subarray(4, 4 + length).toString('utf8')
      pending = pending.subarray(4 + length)
      const devices: DeviceObservation[] = []
      for (const line of body.split('\n').filter(Boolean)) {
        const [id, type] = line.split('\t')
        if (!id || !type) return fail('invalid-device-frame')
        devices.push({ id, type })
      }
      clearTimeout(startup)
      onSnapshot(devices)
    }
  })
  return stop
}
