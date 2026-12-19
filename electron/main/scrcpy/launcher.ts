import { type ChildProcess, spawn } from 'node:child_process'
import { join } from 'node:path'
import { captureDeviceConnection } from '../adb/client'
import { sessions as sessionManager } from '../sessions/manager'
import { app } from 'electron'
import type { ScrcpyStatus } from '../../../src/shared/types'
import { tokenizeExtraFlags } from '../../../src/shared/validators'
import { resolveBinaryPath } from '../config/binaries'
import { logsRepo, presetsRepo } from '../db/repositories'

interface ActiveScrcpyProcess {
  proc: ChildProcess
  status: ScrcpyStatus
}

const activeProcesses = new Map<string, ActiveScrcpyProcess>()
let onStatusChangeCb: ((status: ScrcpyStatus) => void) | null = null

export function setScrcpyStatusListener(cb: (status: ScrcpyStatus) => void): void {
  onStatusChangeCb = cb
}

function emitStatus(status: ScrcpyStatus): void {
  if (onStatusChangeCb) onStatusChangeCb(status)
}

export function getAllScrcpyStatuses(): ScrcpyStatus[] {
  return Array.from(activeProcesses.values()).map((entry) => entry.status)
}

function validateMirrorArgs(tokens: string[]): void {
  const booleans = new Set(['-S', '-w', '--turn-screen-off', '--stay-awake', '--no-audio', '--no-control', '--always-on-top', '--fullscreen', '--show-touches', '--power-off-on-close'])
  const options = new Set(['-m', '-b', '--max-size', '--video-bit-rate', '--max-fps', '--window-title', '--window-width', '--window-height', '--video-codec'])
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    if (booleans.has(token)) continue
    const [name, inline] = token.split('=', 2)
    if (!options.has(name)) throw new Error('Unsupported scrcpy option: ' + name)
    const value = inline ?? tokens[++index]
    if (!value || value.startsWith('-')) throw new Error('Missing scrcpy option value')
  }
}

export async function launchScrcpy(
  deviceId: string,
  presetId: string,
  options?: { recordVideo?: boolean; customArgs?: string | null }
): Promise<ScrcpyStatus> {
  const assertConnection = captureDeviceConnection(deviceId)
  const preset = presetsRepo.getById(presetId)
  if (!preset) {
    throw new Error(`Preset not found: ${presetId}`)
  }

  // Stop any existing scrcpy session for this device first
  if (activeProcesses.has(deviceId)) {
    await stopScrcpy(deviceId)
  }

  const scrcpyBin = await resolveBinaryPath('scrcpy')
  const args: string[] = ['-s', deviceId]

  if (options?.customArgs !== undefined) {
    const customTokens = tokenizeExtraFlags(options.customArgs)
    if (customTokens.length > 0) {
      validateMirrorArgs(customTokens)
      args.push(...customTokens)
    }
  } else {
    if (preset.maxSize) {
      args.push('-m', String(preset.maxSize))
    }
    if (preset.bitRate) {
      args.push('-b', preset.bitRate)
    }
    if (preset.maxFps) {
      args.push('--max-fps', String(preset.maxFps))
    }
    if (preset.turnScreenOff) {
      args.push('-S')
    }
    if (preset.stayAwake) {
      args.push('-w')
    }

    const extra = tokenizeExtraFlags(preset.extraFlags)
    if (extra.length > 0) {
      validateMirrorArgs(extra)
      args.push(...extra)
    }
  }

  if (options?.recordVideo) {
    const ts = new Date().toISOString().replace(/[:.]/g, '-')
    const recordPath = join(app.getPath('downloads'), `NexusADB-recording-${ts}.mp4`)
    args.push('--record', recordPath)
  }

  assertConnection()
  const proc = spawn(scrcpyBin, args, {
    shell: false,
    env: { ...process.env, ADB: await resolveBinaryPath('adb') },
    stdio: ['ignore', 'pipe', 'pipe']
  })

  const status: ScrcpyStatus = {
    deviceId,
    presetId: preset.id,
    presetName: preset.name,
    pid: proc.pid ?? null,
    running: true,
    startedAt: new Date().toISOString()
  }

  activeProcesses.set(deviceId, { proc, status })
  sessionManager.register('scrcpy:' + deviceId, { deviceId, assertConnection, stop: () => { void stopScrcpy(deviceId) } })
  emitStatus(status)

  proc.stdout?.resume()
  let stderrBuf = ''
  proc.stderr?.on('data', (chunk: Buffer) => {
    stderrBuf = (stderrBuf + chunk.toString('utf8')).slice(-2000)
  })

  proc.on('error', (err) => {
    if (activeProcesses.get(deviceId)?.proc !== proc) return
    activeProcesses.delete(deviceId)
    sessionManager.release('scrcpy:' + deviceId)
    const errStatus: ScrcpyStatus = {
      ...status,
      running: false,
      pid: null,
      error: err.message
    }
    logsRepo.add({
      deviceId,
      command: `scrcpy ${args.join(' ')}`,
      status: 'error',
      output: err.message
    })
    emitStatus(errStatus)
  })

  proc.on('exit', (code) => {
    if (activeProcesses.get(deviceId)?.proc !== proc) return
    activeProcesses.delete(deviceId)
    sessionManager.release('scrcpy:' + deviceId)
    const exitStatus: ScrcpyStatus = {
      ...status,
      running: false,
      pid: null,
      error: code && code !== 0 ? stderrBuf.trim() || `Exited with code ${code}` : undefined
    }
    logsRepo.add({
      deviceId,
      command: `scrcpy ${args.join(' ')}`,
      status: code && code !== 0 ? 'error' : 'ok',
      output: exitStatus.error ?? `scrcpy exited cleanly (code ${code ?? 0})`
    })
    emitStatus(exitStatus)
  })

  logsRepo.add({
    deviceId,
    command: `scrcpy ${args.join(' ')}`,
    status: 'ok',
    output: `Launched PID ${proc.pid ?? 'unknown'}`
  })

  return status
}

export async function stopScrcpy(deviceId: string): Promise<boolean> {
  const active = activeProcesses.get(deviceId)
  if (!active) return false

  try {
    active.proc.kill()
  } catch {
    // ignore if already exited
  }
  activeProcesses.delete(deviceId)
  sessionManager.release('scrcpy:' + deviceId)
  emitStatus({
    ...active.status,
    running: false,
    pid: null
  })
  return true
}

export function stopAllScrcpy(): void {
  for (const [deviceId, active] of activeProcesses.entries()) {
    try {
      active.proc.kill()
    } catch {
      // ignore
    }
    activeProcesses.delete(deviceId)
  }
}
