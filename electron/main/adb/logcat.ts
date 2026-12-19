import type { EventEmitter } from 'node:events'
import type { LogcatEntry, LogcatLevel } from '../../../src/shared/types'
import { sessions as sessionManager } from '../sessions/manager'
import { captureDeviceConnection, getAdbClient, runDeviceShell } from './client'

interface LogcatReaderHandle extends EventEmitter {
  end?: () => void
}

let activeReader: LogcatReaderHandle | null = null
let flushTimer: NodeJS.Timeout | null = null
let pendingBatch: LogcatEntry[] = []
let seqId = 1
let generation = 0

const PRIORITY_MAP: Record<number, LogcatLevel> = {
  2: 'V',
  3: 'D',
  4: 'I',
  5: 'W',
  6: 'E',
  7: 'F'
}

export async function startLogcat(
  deviceId: string,
  onBatch: (entries: LogcatEntry[]) => void
): Promise<void> {
  stopLogcat()
  const assertConnection = captureDeviceConnection(deviceId)
  const request = generation

  const reader = (await getAdbClient()
    .getDevice(deviceId)
    .openLogcat({ clear: false })) as unknown as LogcatReaderHandle
  if (request !== generation) { reader.end?.(); throw new Error('Logcat start cancelled') }
  try { assertConnection() } catch (error) { reader.end?.(); throw error }
  activeReader = reader
  sessionManager.register('logcat', { deviceId, assertConnection, stop: stopLogcat })

  flushTimer = setInterval(() => {
    if (pendingBatch.length > 0) {
      const batch = pendingBatch.splice(0, 250)
      onBatch(batch)
    }
  }, 80)

  reader.on(
    'entry',
    (entry: {
      date?: Date
      pid?: number
      tid?: number
      priority?: number
      tag?: string
      message?: string
    }) => {
      const level = PRIORITY_MAP[entry.priority ?? 4] ?? 'I'
      pendingBatch.push({
        id: seqId++,
        timestamp: (entry.date ?? new Date()).toISOString().slice(11, 23),
        pid: entry.pid ?? 0,
        tid: entry.tid ?? 0,
        level,
        tag: entry.tag ?? 'unknown',
        message: entry.message ?? ''
      })
      if (pendingBatch.length > 1000) {
        pendingBatch.splice(0, pendingBatch.length - 1000)
      }
    }
  )

  reader.on('error', () => {
    if (activeReader === reader) stopLogcat()
  })
  reader.on('end', () => { if (activeReader === reader) stopLogcat() })
}

export function stopLogcat(): void {
  generation++
  sessionManager.release('logcat')
  if (flushTimer) {
    clearInterval(flushTimer)
    flushTimer = null
  }
  pendingBatch = []
  if (activeReader) {
    try {
      activeReader.removeAllListeners?.()
      activeReader.end?.()
    } catch {
      // ignore
    }
    activeReader = null
  }
}

export async function clearDeviceLogcat(deviceId: string): Promise<void> {
  await runDeviceShell(deviceId, 'logcat -c')
}
