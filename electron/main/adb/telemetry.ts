import {
  parseBatteryDumpsys,
  parseMemInfo,
  parseWmDensity,
  parseWmSize
} from '../../../src/shared/parsers'
import type { DeviceTelemetry } from '../../../src/shared/types'
import { logsRepo } from '../db/repositories'
import { captureDeviceConnection, runDeviceShell } from './client'
import { connectionDiagnostic, deviceReference, errorCategory } from './diagnostics'

const inFlight = new Map<string, { assertConnection: () => void; result: Promise<DeviceTelemetry> }>()

export function getDeviceTelemetry(deviceId: string): Promise<DeviceTelemetry> {
  const assertConnection = captureDeviceConnection(deviceId)
  const previous = inFlight.get(deviceId)
  if (previous) {
    try { previous.assertConnection(); return previous.result } catch { /* Old connection */ }
  }
  const began = Date.now()
  const result = collectTelemetry(deviceId).then(value => {
    assertConnection()
    connectionDiagnostic('telemetry-complete', { device: deviceReference(deviceId), durationMs: Date.now() - began })
    return value
  }).catch(error => {
    connectionDiagnostic('telemetry-error', { device: deviceReference(deviceId), category: errorCategory(error) })
    throw error
  }).finally(() => {
    if (inFlight.get(deviceId)?.result === result) inFlight.delete(deviceId)
  })
  inFlight.set(deviceId, { assertConnection, result })
  return result
}

async function collectTelemetry(deviceId: string): Promise<DeviceTelemetry> {
  const [batteryRaw, memRaw, sizeRaw, densityRaw] = await Promise.all([
    runDeviceShell(deviceId, 'dumpsys battery'),
    runDeviceShell(deviceId, 'cat /proc/meminfo'),
    runDeviceShell(deviceId, 'wm size'),
    runDeviceShell(deviceId, 'wm density')
  ])

  const battery = parseBatteryDumpsys(batteryRaw)
  const mem = parseMemInfo(memRaw)
  const size = parseWmSize(sizeRaw)
  const density = parseWmDensity(densityRaw)

  return {
    batteryLevel: battery.level,
    batteryTempC: battery.tempC,
    batteryStatus: battery.status,
    batteryVoltageMv: battery.voltageMv,
    batteryHealth: battery.health,
    memTotalMb: mem.totalMb,
    memAvailableMb: mem.availableMb,
    memUsedMb: mem.usedMb,
    memUsedPercent: mem.usedPercent,
    screenWidth: size.physicalWidth,
    screenHeight: size.physicalHeight,
    overrideWidth: size.overrideWidth,
    overrideHeight: size.overrideHeight,
    densityDpi: density.physicalDensity,
    overrideDensityDpi: density.overrideDensity
  }
}

export async function setDeviceDisplay(
  deviceId: string,
  opts: { width?: number | null; height?: number | null; density?: number | null }
): Promise<void> {
  const cmds: string[] = []
  if (opts.width && opts.height) {
    cmds.push(`wm size ${opts.width}x${opts.height}`)
  }
  if (opts.density) {
    cmds.push(`wm density ${opts.density}`)
  }
  if (cmds.length === 0) return

  const fullCmd = cmds.join(' && ')
  const output = await runDeviceShell(deviceId, fullCmd)
  logsRepo.add({
    deviceId,
    command: fullCmd,
    status: 'ok',
    output: output || 'Display parameters updated'
  })
}

export async function resetDeviceDisplay(deviceId: string): Promise<void> {
  const cmd = 'wm size reset && wm density reset'
  const output = await runDeviceShell(deviceId, cmd)
  logsRepo.add({
    deviceId,
    command: cmd,
    status: 'ok',
    output: output || 'Display reset to physical defaults'
  })
}
