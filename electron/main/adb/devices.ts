import { createWriteStream } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type {
  HardwareInfo,
  PowerAction,
  ProcessEntry,
  RebootMode
} from '../../../src/shared/types'
import { quoteShellArg } from '../../../src/shared/validators'
import { devicesRepo, logsRepo } from '../db/repositories'
import { getAdbClient, runDeviceShell } from './client'

export async function enableTcpIp(deviceId: string, port = 5555): Promise<number> {
  const client = getAdbClient()
  const assignedPort = await client.getDevice(deviceId).tcpip(port)
  logsRepo.add({
    deviceId,
    command: `adb tcpip ${port}`,
    status: 'ok',
    output: `Listening on port ${assignedPort}`
  })
  return assignedPort
}

export async function connectTcpIp(host: string, port = 5555, label?: string): Promise<string> {
  const client = getAdbClient()
  const id = await client.connect(host, port)
  const normalizedId = id.includes(':') ? id : `${host}:${port}`
  devicesRepo.upsert({
    id: normalizedId,
    label: label && label.trim() ? label.trim() : normalizedId,
    connectionType: 'tcpip',
    host,
    port,
    lastConnectedAt: new Date().toISOString()
  })
  logsRepo.add({
    deviceId: normalizedId,
    command: `adb connect ${host}:${port}`,
    status: 'ok',
    output: `Connected to ${normalizedId}`
  })
  return normalizedId
}

export async function disconnectTcpIp(host: string, port = 5555): Promise<void> {
  const client = getAdbClient()
  await client.disconnect(host, port)
  logsRepo.add({
    deviceId: `${host}:${port}`,
    command: `adb disconnect ${host}:${port}`,
    status: 'ok',
    output: 'Disconnected'
  })
}

export async function sendPowerAction(deviceId: string, action: PowerAction): Promise<void> {
  const keycode = action === 'wake' ? 224 : action === 'sleep' ? 223 : 26
  const cmd = `input keyevent ${keycode}`
  await runDeviceShell(deviceId, cmd)
  logsRepo.add({
    deviceId,
    command: cmd,
    status: 'ok',
    output: `Power action: ${action}`
  })
}

export async function rebootDevice(deviceId: string, mode: RebootMode): Promise<void> {
  const client = getAdbClient()
  const device = client.getDevice(deviceId)
  if (mode === 'normal') {
    await device.reboot()
  } else {
    await runDeviceShell(deviceId, `reboot ${mode}`)
  }
  logsRepo.add({
    deviceId,
    command: mode === 'normal' ? 'adb reboot' : `adb reboot ${mode}`,
    status: 'ok',
    output: `Rebooting (${mode})`
  })
}

export async function getHardwareInfo(deviceId: string): Promise<HardwareInfo> {
  const props = await getAdbClient().getDevice(deviceId).getProperties()
  const sdkRaw = Number(props['ro.build.version.sdk'])
  return {
    model: props['ro.product.model'] || props['ro.product.device'] || null,
    manufacturer: props['ro.product.manufacturer'] || props['ro.product.brand'] || null,
    serial: props['ro.serialno'] || props['ro.boot.serialno'] || deviceId,
    cpuPlatform: props['ro.board.platform'] || props['ro.hardware'] || null,
    abi: props['ro.product.cpu.abi'] || null,
    androidVersion: props['ro.build.version.release'] || null,
    sdkVersion: Number.isFinite(sdkRaw) && sdkRaw > 0 ? sdkRaw : null,
    buildId: props['ro.build.display.id'] || props['ro.build.id'] || null,
    securityPatch: props['ro.build.version.security_patch'] || null
  }
}

export async function sendKeyEvent(deviceId: string, keyCode: number): Promise<void> {
  const cmd = `input keyevent ${keyCode}`
  await runDeviceShell(deviceId, cmd)
}

export async function takeScreenshot(deviceId: string): Promise<{ path: string }> {
  const client = getAdbClient()
  const stream = await client.getDevice(deviceId).screencap()
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const outPath = join(app.getPath('downloads'), `NexusADB-screenshot-${ts}.png`)

  await new Promise<void>((resolve, reject) => {
    const ws = createWriteStream(outPath)
    stream.on('error', reject)
    ws.on('error', reject)
    ws.on('finish', () => resolve())
    stream.pipe(ws)
  })

  logsRepo.add({
    deviceId,
    command: 'adb exec-out screencap -p',
    status: 'ok',
    output: outPath
  })

  return { path: outPath }
}

export async function getIconBlacklist(deviceId: string): Promise<string[]> {
  const raw = (await runDeviceShell(deviceId, 'settings get secure icon_blacklist')).trim()
  if (!raw || raw === 'null') return []
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export async function setIconBlacklist(deviceId: string, icons: string[]): Promise<void> {
  const cmd =
    icons.length === 0
      ? 'settings delete secure icon_blacklist'
      : `settings put secure icon_blacklist ${quoteShellArg(icons.join(','))}`
  await runDeviceShell(deviceId, cmd)
  logsRepo.add({
    deviceId,
    command: cmd,
    status: 'ok',
    output: icons.length === 0 ? 'Cleared icon_blacklist' : icons.join(',')
  })
}

export async function listDeviceProcesses(deviceId: string): Promise<ProcessEntry[]> {
  const raw = await runDeviceShell(deviceId, 'top -n 1 -b -m 25')
  const entries: ProcessEntry[] = []

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    // Android toybox top: PID USER PR NI VIRT RES SHR S %CPU %MEM TIME+ ARGS
    const parts = trimmed.split(/\s+/)
    if (parts.length < 11) continue
    const pid = Number(parts[0])
    if (!Number.isInteger(pid) || pid <= 0) continue

    const user = parts[1]
    const resToken = parts[5] ?? '0'
    let rssKb = 0
    if (/^\d+(\.\d+)?[GMK]$/i.test(resToken)) {
      const num = parseFloat(resToken)
      const unit = resToken.slice(-1).toUpperCase()
      rssKb =
        unit === 'G'
          ? Math.round(num * 1024 * 1024)
          : unit === 'M'
            ? Math.round(num * 1024)
            : Math.round(num)
    } else if (/^\d+$/.test(resToken)) {
      rssKb = Number(resToken)
    }

    const cpuPercent = Number.parseFloat(parts[8] ?? '0') || 0
    const memPercent = Number.parseFloat(parts[9] ?? '0') || 0
    const name = parts.slice(11).join(' ') || parts[10] || 'unknown'

    entries.push({ pid, user, cpuPercent, memPercent, rssKb, name })
  }

  return entries
}

export async function forceStopPackage(deviceId: string, packageId: string): Promise<void> {
  const cmd = `am force-stop ${quoteShellArg(packageId)}`
  await runDeviceShell(deviceId, cmd)
  logsRepo.add({
    deviceId,
    command: cmd,
    status: 'ok',
    output: `Force-stopped ${packageId}`
  })
}
