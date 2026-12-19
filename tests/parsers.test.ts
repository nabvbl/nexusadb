import { describe, expect, it } from 'vitest'
import {
  parseBatteryDumpsys,
  parseMemInfo,
  parsePmListPackages,
  parseWmDensity,
  parseWmSize
} from '../src/shared/parsers'

describe('telemetry and adb parsers', () => {
  it('parses dumpsys battery output accurately', () => {
    const raw = `
Current Battery Service state:
  AC powered: false
  USB powered: true
  status: 2
  health: 2
  level: 84
  voltage: 4185
  temperature: 312
`
    const parsed = parseBatteryDumpsys(raw)
    expect(parsed.level).toBe(84)
    expect(parsed.tempC).toBe(31.2)
    expect(parsed.status).toBe('Charging')
    expect(parsed.health).toBe('Good')
    expect(parsed.voltageMv).toBe(4185)
  })

  it('converts microvolt battery readings to millivolts', () => {
    const raw = `
  level: 50
  voltage: 4120000
  temperature: 280
`
    expect(parseBatteryDumpsys(raw).voltageMv).toBe(4120)
  })

  it('parses /proc/meminfo into MB and percentage', () => {
    const raw = `
MemTotal:        8192000 kB
MemFree:          512000 kB
MemAvailable:    3072000 kB
`
    const mem = parseMemInfo(raw)
    expect(mem.totalMb).toBe(8000)
    expect(mem.availableMb).toBe(3000)
    expect(mem.usedMb).toBe(5000)
    expect(mem.usedPercent).toBe(62.5)
  })

  it('parses wm size physical and override dimensions', () => {
    const raw = `
Physical size: 1080x2400
Override size: 720x1600
`
    expect(parseWmSize(raw)).toEqual({
      physicalWidth: 1080,
      physicalHeight: 2400,
      overrideWidth: 720,
      overrideHeight: 1600
    })
  })

  it('parses wm density physical and override DPI', () => {
    const raw = `
Physical density: 420
Override density: 360
`
    expect(parseWmDensity(raw)).toEqual({
      physicalDensity: 420,
      overrideDensity: 360
    })
  })

  it('parses pm list packages output', () => {
    const raw = `
package:com.android.settings
package:com.example.demo
`
    expect(parsePmListPackages(raw)).toEqual(['com.android.settings', 'com.example.demo'])
  })
})
