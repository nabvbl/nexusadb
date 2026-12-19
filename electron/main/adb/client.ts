import { createHash, randomUUID } from 'node:crypto'
import { connect } from 'node:net'
import { execFile } from 'node:child_process'
import type { Duplex } from 'node:stream'
import { promisify } from 'node:util'
import * as adbkit from '@devicefarmer/adbkit'
import type { Client } from '@devicefarmer/adbkit'
import type { DeviceConnectionType, DeviceStatus, TrackedDevice } from '../../../src/shared/types'
import { quoteShellArg } from '../../../src/shared/validators'
import { resolveBinaryPath } from '../config/binaries'
import { DeviceRegistry } from './registry'
import { openDeviceTracker } from './tracker'
import { connectionDiagnostic, deviceReference, errorCategory } from './diagnostics'
import { devicesRepo } from '../db/repositories'

const execFileAsync = promisify(execFile)

let clientInstance: Client | null = null
let closeTracker: (() => void) | null = null
let trackingAvailable = false
let trackerReconnectTimer: NodeJS.Timeout | null = null
let serverRunning = false
let stopping = false
let generation = 0
let ensurePromise: Promise<boolean> | null = null

const liveDevicesMap = new DeviceRegistry()
let onDevicesChangedCb: ((devices: TrackedDevice[], serverUp: boolean) => void) | null = null

type AdbNamespace = {
  createClient?: (options?: { host?: string; port?: number; bin?: string; timeout?: number }) => Client
  Adb?: { createClient?: (options?: { host?: string; port?: number; bin?: string; timeout?: number }) => Client }
  default?: { createClient?: (options?: { host?: string; port?: number; bin?: string; timeout?: number }) => Client }
}

function resolveAdbCreateClient(): (options?: { host?: string; port?: number; bin?: string; timeout?: number }) => Client {
  const mod = adbkit as unknown as AdbNamespace
  const target = mod.Adb?.createClient
    ? mod.Adb
    : mod.default?.createClient
      ? mod.default
      : mod
  const fn = target.createClient
  if (typeof fn !== 'function') {
    throw new Error('Failed to resolve Adb.createClient from @devicefarmer/adbkit')
  }
  return fn.bind(target)
}

export function getAdbClient(): Client {
  if (!clientInstance) {
    const createClient = resolveAdbCreateClient()
    clientInstance = createClient({ host: '127.0.0.1', port: 5037, bin: process.platform === 'win32' ? 'NUL' : '/dev/null', timeout: 15000 })
    clientInstance.on('error', error => connectionDiagnostic('command-client-error', { category: errorCategory(error) }))
  }
  return clientInstance
}

export function captureDeviceConnection(deviceId: string, expectedGeneration?: string): () => void {
  return liveDevicesMap.capture(deviceId, expectedGeneration)
}

export async function deviceFingerprint(deviceId: string): Promise<string | null> {
  const current = captureDeviceConnection(deviceId)
  const props = await getAdbClient().getDevice(deviceId).getProperties()
  current()
  const serial = props['ro.serialno'] || props['ro.boot.serialno']
  if (!serial || serial.toLowerCase() === 'unknown') return null
  return createHash('sha256').update(JSON.stringify([serial, props['ro.product.device'], props['ro.product.manufacturer']])).digest('hex')
}

export function isAdbServerRunning(): boolean {
  return serverRunning
}

export function readStreamToString(stream: Duplex, timeoutMs = 15000): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let settled = false
    let bytes = 0
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        stream.destroy()
        reject(new Error('ADB stream timed out; result unknown'))
      }
    }, timeoutMs)

    stream.on('data', (chunk: Buffer | string) => {
      if (settled) return
      bytes += Buffer.byteLength(chunk)
      if (bytes > 16 * 1024 * 1024) {
        settled = true
        clearTimeout(timer)
        stream.destroy()
        reject(new Error('ADB output exceeds limit'))
        return
      }
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk)
    })
    stream.on('end', () => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        resolve(Buffer.concat(chunks).toString('utf8'))
      }
    })
    stream.on('close', () => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(new Error('ADB stream closed before completion'))
      }
    })
    stream.on('error', (err: Error) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(err)
      }
    })
  })
}

export async function runDeviceShell(deviceId: string, command: string, timeoutMs = 20000): Promise<string> {
  const assertConnection = captureDeviceConnection(deviceId)
  const client = getAdbClient()
  const device = client.getDevice(deviceId)
  const marker = '__NEXUS_EXIT_' + randomUUID().replaceAll('-', '') + '__'
  const stream = await device.shell(`sh -c ${quoteShellArg(command)}; printf '\n${marker}%s\n' $?`, { signal: AbortSignal.timeout(timeoutMs) })
  const output = await readStreamToString(stream, timeoutMs)
  const match = new RegExp('\\n' + marker + '(\\d+)\\s*$').exec(output)
  if (!match) throw new Error('ADB command ended without exit status; result unknown')
  if (match[1] !== '0') throw new Error(output.slice(0, match.index).trim() || 'ADB command failed: ' + match[1])
  assertConnection()
  return output.slice(0, match.index)
}

function inferConnectionType(id: string): { connectionType: DeviceConnectionType; host: string | null; port: number } {
  const tcpMatch = /^(.+):(\d+)$/.exec(id)
  if (tcpMatch) {
    return {
      connectionType: 'tcpip',
      host: tcpMatch[1],
      port: Number(tcpMatch[2])
    }
  }
  return { connectionType: 'usb', host: null, port: 5555 }
}

function normalizeStatus(rawType: string): DeviceStatus {
  switch (rawType) {
    case 'device':
    case 'offline':
    case 'unauthorized':
    case 'recovery':
    case 'bootloader':
      return rawType
    default:
      return 'unknown'
  }
}

async function enrichDeviceProperties(id: string): Promise<void> {
  const initial = liveDevicesMap.get(id)
  try {
    const props = await getAdbClient().getDevice(id).getProperties()
    const model = props['ro.product.model'] || props['ro.product.device'] || null
    const androidVersion = props['ro.build.version.release'] || null
    const sdkRaw = Number(props['ro.build.version.sdk'])
    const sdkVersion = Number.isFinite(sdkRaw) && sdkRaw > 0 ? sdkRaw : null
    const inferred = inferConnectionType(id)

    if (stopping || initial !== liveDevicesMap.get(id)) return
    devicesRepo.upsert({
      id,
      connectionType: inferred.connectionType,
      host: inferred.host,
      port: inferred.port,
      model,
      androidVersion,
      sdkVersion,
      lastConnectedAt: new Date().toISOString()
    })
  } catch {
    connectionDiagnostic('property-enrichment-error', { device: deviceReference(id) })
  }
}

export function getMergedDevices(): TrackedDevice[] {
  const savedRows = devicesRepo.listAll()
  const savedById = new Map(savedRows.map((r) => [r.id, r]))
  const result: TrackedDevice[] = []

  for (const [id, live] of liveDevicesMap.entries()) {
    const saved = savedById.get(id)
    const inferred = inferConnectionType(id)
    result.push({
      id,
      status: normalizeStatus(live.type),
      label: saved?.label ?? saved?.model ?? id,
      connectionType: saved?.connectionType ?? inferred.connectionType,
      host: saved?.host ?? inferred.host,
      port: saved?.port ?? inferred.port,
      model: saved?.model ?? null,
      androidVersion: saved?.androidVersion ?? null,
      sdkVersion: saved?.sdkVersion ?? null,
      lastConnectedAt: saved?.lastConnectedAt ?? null,
      connectionGeneration: live.generation,
      isConnected: true
    })
    savedById.delete(id)
  }

  for (const saved of savedById.values()) {
    result.push({
      id: saved.id,
      status: trackingAvailable ? 'offline' : 'unknown',
      label: saved.label,
      connectionType: saved.connectionType,
      host: saved.host,
      port: saved.port,
      model: saved.model,
      androidVersion: saved.androidVersion,
      sdkVersion: saved.sdkVersion,
      lastConnectedAt: saved.lastConnectedAt,
      isConnected: false
    })
  }

  return result
}

function emitDevicesChanged(): void {
  if (!stopping && onDevicesChangedCb) {
    const devices = getMergedDevices()
    connectionDiagnostic('device-state-published', { serverRunning, trackingAvailable, devices: devices.map(d => ({ ref: deviceReference(d.id), status: d.status, generation: d.connectionGeneration })) })
    onDevicesChangedCb(devices, serverRunning)
  }
}

export function probeAdbServer(port = 5037): Promise<'ready' | 'absent' | 'conflict'> {
  return new Promise(resolve => {
    const socket = connect({ host: '127.0.0.1', port })
    let response = ''
    const finish = (status: 'ready' | 'absent' | 'conflict') => {
      socket.destroy()
      resolve(status)
    }
    socket.setTimeout(2500)
    socket.on('connect', () => socket.write('000Chost:version'))
    socket.on('data', chunk => {
      response += chunk.toString('ascii')
      if (response.length >= 12) finish(/^OKAY0004[0-9a-fA-F]{4}/.test(response) ? 'ready' : 'conflict')
    })
    socket.on('timeout', () => finish('conflict'))
    socket.on('end', () => finish('conflict'))
    socket.on('error', (error: NodeJS.ErrnoException) => finish(error.code === 'ECONNREFUSED' ? 'absent' : 'conflict'))
  })
}

export function ensureAdbServer(): Promise<boolean> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const status = await probeAdbServer()
      connectionDiagnostic('server-probe', { status })
      if (status === 'absent' && !stopping) {
        try {
          const adbPath = await resolveBinaryPath('adb')
          await execFileAsync(adbPath, ['-P', '5037', 'start-server'], { timeout: 10000 })
        } catch {
          return false
        }
      }
      return status === 'ready' || (status === 'absent' && await probeAdbServer() === 'ready')
    })().then(ready => { serverRunning = ready; return ready }).finally(() => { ensurePromise = null })
  }
  return ensurePromise
}

export async function startDeviceTracker(
  onChange: (devices: TrackedDevice[], serverUp: boolean) => void
): Promise<void> {
  stopDeviceTracker()
  stopping = false
  const trackerGeneration = ++generation
  const current = () => !stopping && generation === trackerGeneration
  onDevicesChangedCb = onChange

  const connectTracker = async (): Promise<void> => {
    if (!current()) return
    const ok = await ensureAdbServer()
    if (!current()) return
    if (!ok) {
      serverRunning = false
      trackingAvailable = false
      liveDevicesMap.clear()
      connectionDiagnostic('server-unavailable')
      emitDevicesChanged()
      scheduleTrackerReconnect()
      return
    }

    connectionDiagnostic('tracker-start', { attempt: trackerGeneration })
    closeTracker = openDeviceTracker(5037, devices => {
      if (!current()) return
      trackingAvailable = true
      serverRunning = true
      const changed = liveDevicesMap.reconcile(devices)
      connectionDiagnostic('tracker-snapshot', { devices: devices.map(d => ({ ref: deviceReference(d.id), status: d.type })), changes: changed.length })
      emitDevicesChanged()
      for (const dev of changed) {
        if (dev.type === 'device') void enrichDeviceProperties(dev.id).then(() => { if (current()) emitDevicesChanged() })
      }
    }, reason => {
      if (!current()) return
      closeTracker = null
      trackingAvailable = false
      liveDevicesMap.clear()
      connectionDiagnostic('tracker-failure', { reason })
      // Invalidate device scopes immediately. A tracker failure alone does not prove server failure.
      emitDevicesChanged()
      void probeAdbServer().then(status => {
        if (!current()) return
        serverRunning = status === 'ready'
        connectionDiagnostic('server-probe-after-tracker-failure', { status })
        emitDevicesChanged()
        scheduleTrackerReconnect()
      })
    })
  }

  function scheduleTrackerReconnect(): void {
    if (!current() || trackerReconnectTimer) return
    trackerReconnectTimer = setTimeout(() => {
      trackerReconnectTimer = null
      void connectTracker()
    }, 3000)
  }

  await connectTracker()
}

export async function restartAdbServer(): Promise<boolean> {
  const ok = await ensureAdbServer()
  emitDevicesChanged()
  return ok
}

export function stopDeviceTracker(): void {
  stopping = true
  generation++
  liveDevicesMap.clear()
  if (trackerReconnectTimer) {
    clearTimeout(trackerReconnectTimer)
    trackerReconnectTimer = null
  }
  trackingAvailable = false
  closeTracker?.()
  closeTracker = null
}
