import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type { BinariesStatus } from '../../../src/shared/types'
import { settingsRepo } from '../db/repositories'

const execFileAsync = promisify(execFile)

function isExecutable(filePath: string): boolean {
  if (!filePath) return false
  try {
    return isAbsolute(filePath) && statSync(filePath).isFile()
  } catch {
    return false
  }
}

async function resolveFromPath(name: string): Promise<string | null> {
  const cmd = process.platform === 'win32' ? 'where' : 'which'
  try {
    const { stdout } = await execFileAsync(cmd, [name], { timeout: 3000 })
    const first = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean)
    return first && isExecutable(first) ? first : null
  } catch {
    return null
  }
}

export async function resolveBinaryPath(kind: 'adb' | 'scrcpy'): Promise<string> {
  const settings = settingsRepo.getAll()
  const configured = kind === 'adb' ? settings.adbPath : settings.scrcpyPath
  if (configured) {
    if (!isExecutable(configured)) throw new Error('Configured ' + kind + ' executable is unavailable')
    return configured
  }

  const exeName = process.platform === 'win32' ? `${kind}.exe` : kind
  const fromPath = await resolveFromPath(exeName)
  if (fromPath) return fromPath

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? ''
    const userProfile = process.env.USERPROFILE ?? ''
    const candidates =
      kind === 'adb'
        ? [
            join(localAppData, 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
            'C:\\platform-tools\\adb.exe',
            join(userProfile, 'scoop', 'shims', 'adb.exe')
          ]
        : [
            join(userProfile, 'scoop', 'shims', 'scrcpy.exe'),
            'C:\\scrcpy\\scrcpy.exe',
            join(localAppData, 'Programs', 'scrcpy', 'scrcpy.exe')
          ]

    for (const candidate of candidates) {
      if (isExecutable(candidate)) return candidate
    }
  }

  throw new Error(kind + ' executable was not found. Select its path in Settings.')
}

async function getBinaryVersion(binPath: string, kind: 'adb' | 'scrcpy'): Promise<{ found: boolean; version: string | null }> {
  if (!binPath) return { found: false, version: null }
  try {
    const arg = kind === 'adb' ? 'version' : '--version'
    const { stdout } = await execFileAsync(binPath, [arg], { timeout: 4000 })
    const firstLine = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean)
    return { found: true, version: firstLine ?? 'detected' }
  } catch {
    return { found: false, version: null }
  }
}

export async function checkBinariesStatus(adbServerRunning: boolean): Promise<BinariesStatus> {
  const [adbPath, scrcpyPath] = await Promise.all([
    resolveBinaryPath('adb').catch(() => ''),
    resolveBinaryPath('scrcpy').catch(() => '')
  ])

  const [adbInfo, scrcpyInfo] = await Promise.all([
    getBinaryVersion(adbPath, 'adb'),
    getBinaryVersion(scrcpyPath, 'scrcpy')
  ])

  return {
    adbPath,
    adbVersion: adbInfo.version,
    adbFound: adbInfo.found,
    scrcpyPath,
    scrcpyVersion: scrcpyInfo.version,
    scrcpyFound: scrcpyInfo.found,
    adbServerRunning
  }
}
