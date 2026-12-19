import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolveBinaryPath } from '../config/binaries'
import { captureDeviceConnection, runDeviceShell } from './client'

const exec = promisify(execFile)
export async function pairWireless(host: string, port: number, code: string): Promise<void> {
  const adb = await resolveBinaryPath('adb')
  try {
    const result = await exec(adb, ['-P', '5037', 'pair', host + ':' + port, code], { timeout: 20000, windowsHide: true })
    if (!/successfully paired/i.test(result.stdout)) throw new Error('Pairing was not confirmed')
  } catch {
    throw new Error('Pairing failed. Check the pairing port, code and Android wireless debugging screen.')
  }
}

export async function inspectSecurity(deviceId: string) {
  const current = captureDeviceConnection(deviceId)
  const checks = [
    ['Android SDK', 'getprop ro.build.version.sdk'],
    ['Security patch', 'getprop ro.build.version.security_patch'],
    ['Verified boot', 'getprop ro.boot.verifiedbootstate'],
    ['Bootloader lock', 'getprop ro.boot.flash.locked'],
    ['SELinux', 'getenforce'],
    ['Build type', 'getprop ro.build.type'],
    ['ADB enabled', 'settings get global adb_enabled'],
    ['Wireless debugging', 'settings get global adb_wifi_enabled'],
    ['Android users', 'pm list users'],
    ['Storage', 'df -k /data'],
    ['Battery condition', 'dumpsys battery']
  ] as const
  const values = []
  for (const [label, command] of checks) {
    current()
    let value: string | null = null
    try { value = (await runDeviceShell(deviceId, command)).trim() || null } catch { /* unsupported */ }
    current()
    values.push({ label, value })
  }
  const sdk = Number(values.find(check => check.label === 'Android SDK')?.value)
  const capabilities = [
    { label: 'Wireless debugging pairing', status: Number.isFinite(sdk) && sdk > 0 ? (sdk >= 30 ? 'Supported by Android version' : 'Requires Android 11+') : 'Unknown SDK' },
    { label: 'ADB shell', status: 'Available' },
    { label: 'Package scope', status: 'Android user 0' },
    { label: 'SHA-256 transfers', status: 'Requires device checksum command' }
  ]
  return { capturedAt: new Date().toISOString(), checks: values, capabilities }
}
