export interface BatteryInfo {
  level: number | null
  tempC: number | null
  status: string
  voltageMv: number | null
  health: string
}

export interface MemoryInfo {
  totalMb: number | null
  availableMb: number | null
  usedMb: number | null
  usedPercent: number | null
}

export interface WmSizeInfo {
  physicalWidth: number | null
  physicalHeight: number | null
  overrideWidth: number | null
  overrideHeight: number | null
}

export interface WmDensityInfo {
  physicalDensity: number | null
  overrideDensity: number | null
}

const BATTERY_STATUS_MAP: Record<number, string> = {
  1: 'Unknown',
  2: 'Charging',
  3: 'Discharging',
  4: 'Not charging',
  5: 'Full'
}

const BATTERY_HEALTH_MAP: Record<number, string> = {
  1: 'Unknown',
  2: 'Good',
  3: 'Overheat',
  4: 'Dead',
  5: 'Over voltage',
  6: 'Unspecified failure',
  7: 'Cold'
}

export function parseBatteryDumpsys(raw: string): BatteryInfo {
  const levelMatch = /^\s*level:\s*(\d+)/im.exec(raw)
  const tempMatch = /^\s*temperature:\s*(-?\d+)/im.exec(raw)
  const statusMatch = /^\s*status:\s*(\d+)/im.exec(raw)
  const voltageMatch = /^\s*voltage:\s*(\d+)/im.exec(raw)
  const healthMatch = /^\s*health:\s*(\d+)/im.exec(raw)

  const level = levelMatch ? Number(levelMatch[1]) : null
  const tempRaw = tempMatch ? Number(tempMatch[1]) : null
  const tempC = tempRaw !== null && Number.isFinite(tempRaw) ? Math.round((tempRaw / 10) * 10) / 10 : null

  const statusCode = statusMatch ? Number(statusMatch[1]) : 1
  const healthCode = healthMatch ? Number(healthMatch[1]) : 1
  const voltageRaw = voltageMatch ? Number(voltageMatch[1]) : null
  // Some devices report microvolts (> 100000) instead of millivolts
  const voltageMv =
    voltageRaw !== null && Number.isFinite(voltageRaw)
      ? voltageRaw > 100000
        ? Math.round(voltageRaw / 1000)
        : voltageRaw
      : null

  return {
    level,
    tempC,
    status: BATTERY_STATUS_MAP[statusCode] ?? 'Unknown',
    voltageMv,
    health: BATTERY_HEALTH_MAP[healthCode] ?? 'Unknown'
  }
}

export function parseMemInfo(raw: string): MemoryInfo {
  const totalMatch = /^MemTotal:\s*(\d+)\s*kB/im.exec(raw)
  const availMatch = /^MemAvailable:\s*(\d+)\s*kB/im.exec(raw)
  const freeMatch = /^MemFree:\s*(\d+)\s*kB/im.exec(raw)

  if (!totalMatch) {
    return { totalMb: null, availableMb: null, usedMb: null, usedPercent: null }
  }

  const totalKb = Number(totalMatch[1])
  const availKb = availMatch ? Number(availMatch[1]) : freeMatch ? Number(freeMatch[1]) : null
  const totalMb = Math.round(totalKb / 1024)
  const availableMb = availKb !== null ? Math.round(availKb / 1024) : null
  const usedMb = availableMb !== null ? Math.max(0, totalMb - availableMb) : null
  const usedPercent =
    usedMb !== null && totalMb > 0 ? Math.round((usedMb / totalMb) * 1000) / 10 : null

  return { totalMb, availableMb, usedMb, usedPercent }
}

export function parseWmSize(raw: string): WmSizeInfo {
  const physicalMatch = /Physical size:\s*(\d+)x(\d+)/i.exec(raw)
  const overrideMatch = /Override size:\s*(\d+)x(\d+)/i.exec(raw)

  return {
    physicalWidth: physicalMatch ? Number(physicalMatch[1]) : null,
    physicalHeight: physicalMatch ? Number(physicalMatch[2]) : null,
    overrideWidth: overrideMatch ? Number(overrideMatch[1]) : null,
    overrideHeight: overrideMatch ? Number(overrideMatch[2]) : null
  }
}

export function parseWmDensity(raw: string): WmDensityInfo {
  const physicalMatch = /Physical density:\s*(\d+)/i.exec(raw)
  const overrideMatch = /Override density:\s*(\d+)/i.exec(raw)

  return {
    physicalDensity: physicalMatch ? Number(physicalMatch[1]) : null,
    overrideDensity: overrideMatch ? Number(overrideMatch[1]) : null
  }
}

export function parsePmListPackages(raw: string): string[] {
  const result: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const pkg = trimmed.startsWith('package:') ? trimmed.slice(8).trim() : trimmed
    if (pkg) result.push(pkg)
  }
  return result
}
