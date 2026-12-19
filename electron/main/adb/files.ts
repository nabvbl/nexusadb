import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, statSync } from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { basename } from 'node:path'
import type { FileTransferProgress, RemoteFileEntry } from '../../../src/shared/types'
import { quoteShellArg, sanitizeRemotePath } from '../../../src/shared/validators'
import { logsRepo } from '../db/repositories'
import { captureDeviceConnection, getAdbClient, runDeviceShell } from './client'

interface ActiveTransfer {
  cancel: () => void
  progress: FileTransferProgress
}

const activeTransfers = new Map<string, ActiveTransfer>()

async function localHash(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function remoteHash(deviceId: string, path: string): Promise<string> {
  const raw = await runDeviceShell(deviceId, `sha256sum ${quoteShellArg(path)}`, 120000)
  const hash = raw.trim().split(/\s+/)[0]
  if (!/^[a-f0-9]{64}$/i.test(hash)) throw new Error('Device checksum unavailable')
  return hash.toLowerCase()
}

export async function listRemoteDir(deviceId: string, rawPath: string): Promise<RemoteFileEntry[]> {
  const current = captureDeviceConnection(deviceId)
  const safePath = sanitizeRemotePath(rawPath)
  const entries = await getAdbClient().getDevice(deviceId).readdir(safePath)

  current()
  const mapped: RemoteFileEntry[] = entries.map((e) => {
    const isDir = typeof e.isDirectory === 'function' ? e.isDirectory() : false
    const fullPath = safePath === '/' ? `/${e.name}` : `${safePath}/${e.name}`
    return {
      name: e.name,
      path: fullPath,
      isDirectory: isDir,
      size: typeof e.size === 'number' ? e.size : 0,
      modifiedAt: e.mtime instanceof Date ? e.mtime.toISOString() : new Date().toISOString(),
      permissions: typeof e.mode === 'number' ? e.mode.toString(8) : ''
    }
  })

  mapped.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
    return a.name.localeCompare(b.name)
  })

  return mapped
}

export async function createRemoteDir(deviceId: string, rawPath: string): Promise<void> {
  const safePath = sanitizeRemotePath(rawPath)
  if (safePath === '/') throw new Error('Cannot create root directory')
  const cmd = `mkdir -p ${quoteShellArg(safePath)}`
  await runDeviceShell(deviceId, cmd)
  logsRepo.add({ deviceId, command: cmd, status: 'ok', output: 'Directory created' })
}

export async function deleteRemotePath(deviceId: string, rawPath: string): Promise<void> {
  const current = captureDeviceConnection(deviceId)
  const safePath = sanitizeRemotePath(rawPath)
  if (!/^\/(?:sdcard|storage\/emulated\/0)\/.+/.test(safePath)) {
    throw new Error('Deletion is restricted to files in shared storage')
  }
  const resolved = (await runDeviceShell(deviceId, `realpath ${quoteShellArg(safePath)}`)).trim()
  if (!resolved.startsWith('/storage/emulated/0/')) throw new Error('Path resolves outside shared storage')
  current()
  const cmd = `rm -- ${quoteShellArg(resolved)}`
  await runDeviceShell(deviceId, cmd)
  logsRepo.add({ deviceId, command: cmd, status: 'ok', output: 'Deleted remote path' })
}

export async function uploadFileToDevice(
  deviceId: string,
  localPath: string,
  rawRemoteDir: string,
  onProgress: (p: FileTransferProgress) => void
): Promise<string> {
  const assertConnection = captureDeviceConnection(deviceId)
  const safeDir = sanitizeRemotePath(rawRemoteDir)
  const fileName = basename(localPath)
  const resolvedDir = (await runDeviceShell(deviceId, `realpath ${quoteShellArg(safeDir)}`)).trim()
  if (!/^\/storage\/emulated\/0(?:\/|$)/.test(resolvedDir)) throw new Error('Uploads are restricted to shared storage')
  const remotePath = `${resolvedDir}/${fileName}`
  const totalBytes = statSync(localPath).size
  const transferId = `up-${randomUUID()}`
  const temp = `${remotePath}.${randomUUID()}.partial`
  const expected = await localHash(localPath)
  assertConnection()
  const transfer = await getAdbClient().getDevice(deviceId).push(localPath, temp)
  const baseProgress: FileTransferProgress = {
    transferId, deviceId, direction: 'upload', remotePath, localPath,
    bytesTransferred: 0, totalBytes, status: 'running'
  }
  const controller = new AbortController()
  activeTransfers.set(transferId, { progress: baseProgress, cancel: () => controller.abort() })
  onProgress(baseProgress)
  try {
    await new Promise<void>((resolve, reject) => {
      const abort = () => { transfer.cancel(); reject(new Error('Transfer cancelled')) }
      controller.signal.addEventListener('abort', abort, { once: true })
      transfer.on('progress', (stats: { bytesTransferred: number }) => {
        if (!controller.signal.aborted) onProgress({ ...baseProgress, bytesTransferred: stats.bytesTransferred })
      })
      transfer.once('end', resolve)
      transfer.on('error', reject)
    })
    assertConnection()
    if (controller.signal.aborted || await remoteHash(deviceId, temp) !== expected) throw new Error('Upload checksum verification failed or cancelled')
    assertConnection()
    if (controller.signal.aborted) throw new Error('Transfer cancelled')
    await runDeviceShell(deviceId, `[ ! -e ${quoteShellArg(remotePath)} ] && mv -n ${quoteShellArg(temp)} ${quoteShellArg(remotePath)} && [ ! -e ${quoteShellArg(temp)} ]`)
    onProgress({ ...baseProgress, bytesTransferred: totalBytes, status: 'completed' })
    logsRepo.add({ deviceId, command: 'Verified file upload', status: 'ok', output: 'SHA-256 matched' })
  } catch (error) {
    try { assertConnection(); await runDeviceShell(deviceId, `rm -f -- ${quoteShellArg(temp)}`) } catch { /* disconnected; partial file may remain */ }
    onProgress({ ...baseProgress, status: controller.signal.aborted ? 'cancelled' : 'error', error: String(error) })
    throw error
  } finally { activeTransfers.delete(transferId) }

  return transferId
}

export async function downloadFileFromDevice(
  deviceId: string,
  rawRemotePath: string,
  localPath: string,
  totalBytesHint: number,
  onProgress: (p: FileTransferProgress) => void
): Promise<string> {
  const assertConnection = captureDeviceConnection(deviceId)
  const safeRemote = sanitizeRemotePath(rawRemotePath)
  const expectedHash = await remoteHash(deviceId, safeRemote)
  assertConnection()
  const transferId = `down-${randomUUID().slice(0, 8)}`
  const transfer = await getAdbClient().getDevice(deviceId).pull(safeRemote)

  const baseProgress: FileTransferProgress = {
    transferId,
    deviceId,
    direction: 'download',
    remotePath: safeRemote,
    localPath,
    bytesTransferred: 0,
    totalBytes: totalBytesHint,
    status: 'running'
  }

  const controller = new AbortController()
  const tempPath = localPath + '.' + randomUUID() + '.partial'
  const ws = createWriteStream(tempPath, { flags: 'wx' })
  activeTransfers.set(transferId, {
    progress: baseProgress,
    cancel: () => controller.abort()
  })
  onProgress(baseProgress)
  try {
    transfer.on('progress', (stats: { bytesTransferred: number }) => {
      onProgress({ ...baseProgress, bytesTransferred: stats.bytesTransferred })
    })
    await pipeline(transfer, ws, { signal: controller.signal })
    const actual = (await stat(tempPath)).size
    if (totalBytesHint > 0 && actual !== totalBytesHint) throw new Error('Downloaded size differs from expected size')
    assertConnection()
    if (await localHash(tempPath) !== expectedHash) throw new Error('Download checksum mismatch')
    if (controller.signal.aborted) throw new Error('Transfer cancelled')
    assertConnection()
    await rename(tempPath, localPath)
    onProgress({ ...baseProgress, bytesTransferred: actual, status: 'completed' })
  } catch (err) {
    await rm(tempPath, { force: true })
    onProgress({ ...baseProgress, status: controller.signal.aborted ? 'cancelled' : 'error',
      error: err instanceof Error ? err.message : String(err) })
    throw err
  } finally {
    activeTransfers.delete(transferId)
  }

  return transferId
}

export function cancelTransfer(transferId: string): boolean {
  const active = activeTransfers.get(transferId)
  if (!active) return false
  active.cancel()
  activeTransfers.delete(transferId)
  return true
}

export function cancelAllTransfers(): void {
  for (const [id, active] of activeTransfers.entries()) {
    active.cancel()
    activeTransfers.delete(id)
  }
}
