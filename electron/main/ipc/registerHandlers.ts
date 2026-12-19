import { lstat, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { ZodType } from 'zod'
import { z } from 'zod'
import { IPC_CHANNELS, type IpcResult, type PackageState } from '../../../src/shared/types'
import {
  deviceIdSchema,
  displayOverrideSchema,
  forceStopSchema,
  hostSchema,
  iconBlacklistSchema,
  keyeventSchema,
  macroSchema,
  packageBatchSchema,
  packageIdSchema,
  portSchema,
  powerActionSchema,
  rebootSchema,
  scrcpyLaunchSchema,
  scrcpyPresetSchema,
  setLabelSchema,
  settingsUpdateSchema,
  snapshotCreateSchema,
  snapshotRestoreSchema,
  tcpipConnectSchema,
  tcpipEnableSchema
} from '../../../src/shared/validators'
import {
  captureDeviceConnection,
  deviceFingerprint,
  getMergedDevices,
  isAdbServerRunning,
  restartAdbServer,
  runDeviceShell
} from '../adb/client'
import {
  connectTcpIp,
  disconnectTcpIp,
  enableTcpIp,
  forceStopPackage,
  getHardwareInfo,
  getIconBlacklist,
  listDeviceProcesses,
  rebootDevice,
  sendKeyEvent,
  sendPowerAction,
  setIconBlacklist,
  takeScreenshot
} from '../adb/devices'
import {
  executePackageBatch,
  inspectApkFile,
  inspectDevicePackage,
  installApkFile,
  listDevicePackages,
  pullPackageApk
} from '../adb/packages'
import {
  cancelTransfer,
  createRemoteDir,
  deleteRemotePath,
  downloadFileFromDevice,
  listRemoteDir,
  uploadFileToDevice
} from '../adb/files'
import { clearDeviceLogcat, startLogcat, stopLogcat } from '../adb/logcat'
import { startShellSession, stopShellSession, writeShellSession } from '../adb/shellSession'
import { getDeviceTelemetry, resetDeviceDisplay, setDeviceDisplay } from '../adb/telemetry'
import { checkBinariesStatus } from '../config/binaries'
import {
  catalogRepo,
  computeSnapshotDiff,
  devicesRepo,
  logsRepo,
  macrosRepo,
  presetsRepo,
  settingsRepo,
  snapshotsRepo
} from '../db/repositories'
import {
  getAllScrcpyStatuses,
  launchScrcpy,
  setScrcpyStatusListener,
  stopScrcpy
} from '../scrcpy/launcher'
import { syncUadCatalog } from '../sync/uadList'

import { inspectSecurity, pairWireless } from '../adb/intelligence'
import { listOperations, packageOperations } from '../operations/coordinator'
import { connectionDiagnostic, errorCategory } from '../adb/diagnostics'
import { isTrustedRendererUrl, rendererUrl } from './trust'

const grants = new Map<string, number>()
function grant(kind: string, path: string): void {
  grants.set(kind + ':' + path, Date.now() + 30 * 60_000)
}
async function requireGrant(kind: string, path: string): Promise<void> {
  if ((grants.get(kind + ':' + path) ?? 0) < Date.now()) throw new Error('Select the file using the application file picker')
  const stat = await lstat(path)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Expected a regular file')
  if (kind === 'apk' && stat.size > 512 * 1024 * 1024) throw new Error('APK exceeds inspection size limit')
}

export function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data }
}

export function fail(code: string, message: string, details?: unknown): IpcResult<never> {
  return { ok: false, error: { code, message, details } }
}

export function safeHandle<TIn, TOut>(
  channel: string,
  schema: ZodType<TIn> | null,
  handler: (input: TIn) => Promise<TOut> | TOut
): void {
  ipcMain.handle(channel, async (event, rawPayload: unknown) => {
    try {
      if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
          !BrowserWindow.fromWebContents(event.sender) ||
          !isTrustedRendererUrl(event.senderFrame.url, rendererUrl())) {
        return fail('FORBIDDEN', 'Untrusted IPC sender')
      }
      const parsed = schema ? schema.parse(rawPayload) : (undefined as TIn)
      const data = await handler(parsed)
      return ok(data)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      connectionDiagnostic('ipc-error', { channel, category: errorCategory(err) })
      return fail('IPC_ERROR', message)
    }
  })
}

export function broadcastToWindows(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
}

async function confirmDevice(deviceId: string, message: string): Promise<void> {
  const assertConnection = captureDeviceConnection(deviceId)
  const device = getMergedDevices().find(item => item.id === deviceId)
  const result = await dialog.showMessageBox({
    type: 'warning', buttons: ['Cancel', 'Proceed'], defaultId: 0, cancelId: 0,
    message, detail: device?.label + ' (' + deviceId + ')'
  })
  if (result.response !== 1) throw new Error('Operation cancelled')
  assertConnection()
}
export function registerIpcHandlers(): void {
  safeHandle(IPC_CHANNELS.ADB_SECURITY_INSPECT, deviceIdSchema, inspectSecurity)
  safeHandle(IPC_CHANNELS.OPERATIONS_LIST, null, listOperations)
  safeHandle(IPC_CHANNELS.ADB_PAIR, z.object({ host: hostSchema, port: portSchema, code: z.string().regex(/^\d{6}$/) }),
    async ({ host, port, code }) => { await pairWireless(host, port, code); return { paired: true } })
  // ADB & Devices
  safeHandle(IPC_CHANNELS.ADB_LIST_DEVICES, null, () => ({
    devices: getMergedDevices(),
    serverRunning: isAdbServerRunning()
  }))

  safeHandle(IPC_CHANNELS.ADB_RESTART_SERVER, null, async () => {
    const running = await restartAdbServer()
    return { serverRunning: running }
  })

  safeHandle(IPC_CHANNELS.ADB_TCPIP, tcpipEnableSchema, async ({ deviceId, port }) => {
    await confirmDevice(deviceId, 'Enable legacy TCP/IP debugging')
    const assignedPort = await enableTcpIp(deviceId, port)
    return { port: assignedPort }
  })

  safeHandle(IPC_CHANNELS.ADB_CONNECT, tcpipConnectSchema, async ({ host, port, label }) => {
    const id = await connectTcpIp(host, port, label)
    return { id }
  })

  safeHandle(
    IPC_CHANNELS.ADB_DISCONNECT,
    tcpipConnectSchema.pick({ host: true, port: true }),
    async ({ host, port }) => {
      await disconnectTcpIp(host, port)
      return { disconnected: true }
    }
  )

  safeHandle(IPC_CHANNELS.ADB_SET_LABEL, setLabelSchema, ({ deviceId, label }) => {
    devicesRepo.setLabel(deviceId, label)
    broadcastToWindows(IPC_CHANNELS.DEVICES_CHANGED, {
      devices: getMergedDevices(),
      serverRunning: isAdbServerRunning()
    })
    return { updated: true }
  })

  safeHandle(IPC_CHANNELS.ADB_REMOVE_SAVED, deviceIdSchema, (deviceId) => {
    devicesRepo.remove(deviceId)
    broadcastToWindows(IPC_CHANNELS.DEVICES_CHANGED, {
      devices: getMergedDevices(),
      serverRunning: isAdbServerRunning()
    })
    return { removed: true }
  })

  safeHandle(IPC_CHANNELS.ADB_POWER, powerActionSchema, async ({ deviceId, action }) => {
    await sendPowerAction(deviceId, action)
    return { sent: true }
  })

  safeHandle(IPC_CHANNELS.ADB_REBOOT, rebootSchema, async ({ deviceId, mode }) => {
    await confirmDevice(deviceId, 'Reboot device (' + mode + ')')
    await rebootDevice(deviceId, mode)
    return { rebooted: true }
  })

  safeHandle(IPC_CHANNELS.ADB_TELEMETRY, deviceIdSchema, async (deviceId) => {
    return getDeviceTelemetry(deviceId)
  })

  safeHandle(IPC_CHANNELS.ADB_SET_DISPLAY, displayOverrideSchema, async (input) => {
    await setDeviceDisplay(input.deviceId, input)
    return { updated: true }
  })

  safeHandle(IPC_CHANNELS.ADB_RESET_DISPLAY, deviceIdSchema, async (deviceId) => {
    await resetDeviceDisplay(deviceId)
    return { reset: true }
  })

  safeHandle(IPC_CHANNELS.ADB_HARDWARE_INFO, deviceIdSchema, (deviceId) =>
    getHardwareInfo(deviceId)
  )

  safeHandle(IPC_CHANNELS.ADB_KEYEVENT, keyeventSchema, async ({ deviceId, keyCode }) => {
    await sendKeyEvent(deviceId, keyCode)
    return { sent: true }
  })

  safeHandle(IPC_CHANNELS.ADB_SCREENSHOT, deviceIdSchema, (deviceId) => takeScreenshot(deviceId))

  safeHandle(IPC_CHANNELS.ADB_GET_ICON_BLACKLIST, deviceIdSchema, (deviceId) =>
    getIconBlacklist(deviceId)
  )

  safeHandle(IPC_CHANNELS.ADB_SET_ICON_BLACKLIST, iconBlacklistSchema, async ({ deviceId, icons }) => {
    await setIconBlacklist(deviceId, icons)
    return { updated: true }
  })

  safeHandle(IPC_CHANNELS.ADB_PROCESSES, deviceIdSchema, (deviceId) =>
    listDeviceProcesses(deviceId)
  )

  safeHandle(IPC_CHANNELS.ADB_FORCE_STOP, forceStopSchema, async ({ deviceId, packageId }) => {
    await forceStopPackage(deviceId, packageId)
    return { stopped: true }
  })

  safeHandle(IPC_CHANNELS.FILES_SHOW_IN_FOLDER, z.string().min(1), (filePath) => {
    shell.showItemInFolder(filePath)
    return { shown: true }
  })

  // scrcpy
  setScrcpyStatusListener((status) => {
    broadcastToWindows(IPC_CHANNELS.SCRCPY_STATUS, status)
  })
  safeHandle(IPC_CHANNELS.SCRCPY_LIST_PRESETS, null, () => presetsRepo.list())
  safeHandle(IPC_CHANNELS.SCRCPY_SAVE_PRESET, scrcpyPresetSchema, (input) => presetsRepo.save(input))
  safeHandle(IPC_CHANNELS.SCRCPY_DELETE_PRESET, deviceIdSchema, (id) => {
    presetsRepo.delete(id)
    return { deleted: true }
  })
  safeHandle(
    IPC_CHANNELS.SCRCPY_LAUNCH,
    scrcpyLaunchSchema,
    async ({ deviceId, presetId, recordVideo, customArgs }) => {
      return launchScrcpy(deviceId, presetId, { recordVideo, customArgs })
    }
  )
  safeHandle(IPC_CHANNELS.SCRCPY_STOP, deviceIdSchema, async (deviceId) => {
    const stopped = await stopScrcpy(deviceId)
    return { stopped }
  })
  safeHandle(IPC_CHANNELS.SCRCPY_STATUS_ALL, null, () => getAllScrcpyStatuses())

  // Packages & UAD-ng
  safeHandle(IPC_CHANNELS.PACKAGE_DETAIL, z.object({ deviceId: deviceIdSchema, packageId: packageIdSchema }),
    ({ deviceId, packageId }) => inspectDevicePackage(deviceId, packageId))
  safeHandle(IPC_CHANNELS.PACKAGES_LIST, deviceIdSchema, (deviceId) => listDevicePackages(deviceId))
  safeHandle(
    IPC_CHANNELS.PACKAGES_BATCH,
    packageBatchSchema,
    async ({ deviceId, packageIds, action, connectionGeneration }) => {
      const assertScope = captureDeviceConnection(deviceId, connectionGeneration)
      await confirmDevice(deviceId, `${action} ${packageIds.length} package(s) for Android user 0`)
      assertScope()
      return packageOperations.run(deviceId, async () => {
        const packages = await listDevicePackages(deviceId)
        const state: Record<string, PackageState> = {}
        for (const entry of packages) state[entry.packageId] = entry.state
        const fingerprint = await deviceFingerprint(deviceId)
        assertScope()
        snapshotsRepo.create(deviceId, 'Before ' + action + ' - ' + new Date().toISOString(), state, fingerprint)
        return executePackageBatch(deviceId, packageIds, action, evt =>
          broadcastToWindows(IPC_CHANNELS.PACKAGES_PROGRESS, evt))
      }, action)
    }
  )
  safeHandle(IPC_CHANNELS.UAD_SYNC, null, () => syncUadCatalog())
  safeHandle(IPC_CHANNELS.UAD_STATUS, null, () =>
    catalogRepo.getStatus(settingsRepo.getAll().uadListUrl)
  )

  // APK Inspector & Sideloader
  safeHandle(IPC_CHANNELS.APK_PICK_FILE, null, async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Android Package', extensions: ['apk'] }]
    })
    const path = res.canceled ? null : res.filePaths[0] ?? null
    if (path) grant('apk', path)
    return { path }
  })
  safeHandle(IPC_CHANNELS.APK_INSPECT, z.string().min(1), async (filePath) => { await requireGrant('apk', filePath); return inspectApkFile(filePath) })
  safeHandle(
    IPC_CHANNELS.APK_INSTALL,
    z.object({ deviceId: deviceIdSchema, filePath: z.string().min(1) }),
    async ({ deviceId, filePath }) => {
      const assertScope = captureDeviceConnection(deviceId)
      await requireGrant('apk', filePath)
      assertScope()
      await confirmDevice(deviceId, 'Install selected APK')
      assertScope()
      await packageOperations.run(deviceId, () => installApkFile(deviceId, filePath), 'APK install')
      return { installed: true }
    }
  )
  safeHandle(
    IPC_CHANNELS.APK_PULL,
    z.object({ deviceId: deviceIdSchema, packageId: packageIdSchema }),
    async ({ deviceId, packageId }) => {
      const assertScope = captureDeviceConnection(deviceId)
      const res = await dialog.showOpenDialog({
        properties: ['openDirectory', 'createDirectory']
      })
      if (res.canceled || res.filePaths.length === 0) {
        return { cancelled: true, path: null }
      }
      assertScope()
      const savedPath = await pullPackageApk(deviceId, packageId, res.filePaths[0])
      return { cancelled: false, path: savedPath }
    }
  )

  // Snapshots & Rollback
  safeHandle(IPC_CHANNELS.SNAPSHOT_LIST, deviceIdSchema.optional(), (deviceId) =>
    snapshotsRepo.listByDevice(deviceId)
  )
  safeHandle(IPC_CHANNELS.SNAPSHOT_CREATE, snapshotCreateSchema, async ({ deviceId, name }) => {
    const assertScope = captureDeviceConnection(deviceId)
    const pkgs = await listDevicePackages(deviceId)
    const stateMap: Record<string, PackageState> = {}
    for (const p of pkgs) {
      stateMap[p.packageId] = p.state
    }
    const fingerprint = await deviceFingerprint(deviceId)
    assertScope()
    return snapshotsRepo.create(deviceId, name, stateMap, fingerprint)
  })
  safeHandle(IPC_CHANNELS.SNAPSHOT_DELETE, z.string().min(1), (id) => {
    snapshotsRepo.delete(id)
    return { deleted: true }
  })
  safeHandle(
    IPC_CHANNELS.SNAPSHOT_DIFF,
    z.object({ deviceId: deviceIdSchema, snapshotId: z.string().min(1) }),
    async ({ deviceId, snapshotId }) => {
      const snap = snapshotsRepo.getById(snapshotId)
      if (!snap || snap.deviceId !== deviceId) throw new Error('Snapshot does not belong to this device')
      if (!snap.deviceFingerprint || snap.deviceFingerprint !== await deviceFingerprint(deviceId)) throw new Error('Snapshot identity cannot be verified. Create a fresh snapshot for this device.')
      const pkgs = await listDevicePackages(deviceId)
      const currentMap: Record<string, PackageState> = {}
      for (const p of pkgs) {
        currentMap[p.packageId] = p.state
      }
      return computeSnapshotDiff(snap.packages, currentMap)
    }
  )
  safeHandle(
    IPC_CHANNELS.SNAPSHOT_RESTORE,
    snapshotRestoreSchema,
    async ({ deviceId, snapshotId, packageIds, connectionGeneration }) => {
      const assertScope = captureDeviceConnection(deviceId, connectionGeneration)
      await confirmDevice(deviceId, 'Restore package states for user 0')
      assertScope()
      return packageOperations.run(deviceId, async () => {
      const snap = snapshotsRepo.getById(snapshotId)
      if (!snap || snap.deviceId !== deviceId) throw new Error('Snapshot does not belong to this device')
      if (!snap.deviceFingerprint || snap.deviceFingerprint !== await deviceFingerprint(deviceId)) throw new Error('Snapshot identity cannot be verified. Create a fresh snapshot for this device.')
      const pkgs = await listDevicePackages(deviceId)
      const currentMap: Record<string, PackageState> = {}
      for (const p of pkgs) currentMap[p.packageId] = p.state
      assertScope()
      const assertConnection = assertScope
      const changes = computeSnapshotDiff(snap.packages, currentMap).filter(item =>
        item.savedState !== null && item.changeType !== 'unchanged' &&
        (!packageIds || packageIds.includes(item.packageId)))
      const emit = (evt: unknown) => broadcastToWindows(IPC_CHANNELS.PACKAGES_PROGRESS, evt)
      let succeeded = 0
      let failed = 0
      for (const item of changes) {
        assertConnection()
        const pkg = item.packageId
        if (item.savedState !== 'uninstalled' && (!item.currentState || item.currentState === 'uninstalled')) {
          const restored = await executePackageBatch(deviceId, [pkg], 'restore', emit)
          if (restored.failed) {
            failed++
            continue
          }
        }
        const action = item.savedState === 'enabled' ? 'enable' : item.savedState === 'disabled' ? 'disable' : 'uninstall'
        const result = await executePackageBatch(deviceId, [pkg], action, emit)
        succeeded += result.succeeded
        failed += result.failed
      }
      return { succeeded, failed }
    }, 'Snapshot restore')
    }
  )

  safeHandle(
    IPC_CHANNELS.ADB_RUN_SHELL,
    tcpipEnableSchema.pick({ deviceId: true }).extend({ command: macroSchema.shape.command }),
    async ({ deviceId, command }) => {
      try {
        const output = await runDeviceShell(deviceId, command)
        logsRepo.add({ deviceId, command: 'Operator shell command', status: 'ok', output: 'Command completed' })
        return { output }
      } catch (err) {
        logsRepo.add({ deviceId, command: 'Operator shell command', status: 'error', output: 'Command failed' })
        throw err
      }
    }
  )

  // Macros
  safeHandle(IPC_CHANNELS.MACROS_LIST, null, () => macrosRepo.list())
  safeHandle(IPC_CHANNELS.MACROS_SAVE, macroSchema, (input) =>
    macrosRepo.save({ ...input, hotkey: input.hotkey ?? null })
  )
  safeHandle(IPC_CHANNELS.MACROS_DELETE, deviceIdSchema, (id) => {
    macrosRepo.delete(id)
    return { deleted: true }
  })

  // Settings & Binaries
  safeHandle(IPC_CHANNELS.SETTINGS_GET, null, () => settingsRepo.getAll())
  safeHandle(IPC_CHANNELS.SETTINGS_UPDATE, settingsUpdateSchema, async (patch) => {
    const current = settingsRepo.getAll()
    for (const key of ['adbPath', 'scrcpyPath'] as const) {
      const path = patch[key]
      if (path && path !== current[key]) await requireGrant('binary', path)
    }
    return settingsRepo.update(patch)
  })
  safeHandle(IPC_CHANNELS.BINARIES_CHECK, null, () => checkBinariesStatus(isAdbServerRunning()))

  safeHandle(IPC_CHANNELS.BINARIES_PICK, null, async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [{ name: 'Executables', extensions: ['exe'] }]
          : [{ name: 'All Files', extensions: ['*'] }]
    })
    if (res.canceled || res.filePaths.length === 0) return { path: null }
    grant('binary', res.filePaths[0])
    return { path: res.filePaths[0] }
  })

  // Logs
  safeHandle(IPC_CHANNELS.LOGS_LIST, null, () => logsRepo.list(300))
  safeHandle(IPC_CHANNELS.LOGS_CLEAR, null, () => {
    logsRepo.clear()
    return { cleared: true }
  })
  safeHandle(
    IPC_CHANNELS.LOGS_EXPORT,
    z.object({ format: z.enum(['json', 'csv']), content: z.string() }),
    async ({ format, content }) => {
      const res = await dialog.showSaveDialog({
        defaultPath: `nexus-adb-audit.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }]
      })
      if (res.canceled || !res.filePath) return { saved: false, path: null }
      await writeFile(res.filePath, content, 'utf8')
      return { saved: true, path: res.filePath }
    }
  )

  // Remote File Explorer
  safeHandle(
    IPC_CHANNELS.FILES_LIST,
    z.object({ deviceId: deviceIdSchema, remotePath: z.string().min(1) }),
    ({ deviceId, remotePath }) => listRemoteDir(deviceId, remotePath)
  )
  safeHandle(
    IPC_CHANNELS.FILES_MKDIR,
    z.object({ deviceId: deviceIdSchema, remotePath: z.string().min(1) }),
    async ({ deviceId, remotePath }) => {
      await packageOperations.run(deviceId, () => createRemoteDir(deviceId, remotePath), 'Directory creation')
      return { created: true }
    }
  )
  safeHandle(
    IPC_CHANNELS.FILES_DELETE,
    z.object({ deviceId: deviceIdSchema, remotePath: z.string().min(1) }),
    async ({ deviceId, remotePath }) => {
      const assertScope = captureDeviceConnection(deviceId)
      const decision = await dialog.showMessageBox({
        type: 'warning', buttons: ['Cancel', 'Delete'], defaultId: 0, cancelId: 0,
        message: 'Permanently delete this device file?', detail: remotePath
      })
      if (decision.response !== 1) throw new Error('Deletion cancelled')
      assertScope()
      await packageOperations.run(deviceId, () => deleteRemotePath(deviceId, remotePath), 'File deletion')
      return { deleted: true }
    }
  )
  safeHandle(IPC_CHANNELS.FILES_PICK_UPLOAD, null, async () => {
    const res = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] })
    const paths = res.canceled ? [] : res.filePaths
    paths.forEach(path => grant('upload', path))
    return { paths }
  })
  safeHandle(
    IPC_CHANNELS.FILES_UPLOAD,
    z.object({
      deviceId: deviceIdSchema,
      localPath: z.string().min(1),
      remoteDir: z.string().min(1)
    }),
    async ({ deviceId, localPath, remoteDir }) => {
      const assertScope = captureDeviceConnection(deviceId)
      await requireGrant('upload', localPath)
      assertScope()
      const transferId = await packageOperations.run(deviceId, () => uploadFileToDevice(deviceId, localPath, remoteDir, (p) => {
        broadcastToWindows(IPC_CHANNELS.FILES_PROGRESS, p)
      }), 'File upload')
      return { transferId }
    }
  )
  safeHandle(
    IPC_CHANNELS.FILES_DOWNLOAD,
    z.object({
      deviceId: deviceIdSchema,
      remotePath: z.string().min(1),
      sizeHint: z.number().nonnegative().default(0)
    }),
    async ({ deviceId, remotePath, sizeHint }) => {
      const assertScope = captureDeviceConnection(deviceId)
      const res = await dialog.showSaveDialog({ defaultPath: basename(remotePath) })
      if (res.canceled || !res.filePath) return { cancelled: true, transferId: null }
      assertScope()
      const transferId = await downloadFileFromDevice(
        deviceId,
        remotePath,
        res.filePath,
        sizeHint,
        (p) => {
          broadcastToWindows(IPC_CHANNELS.FILES_PROGRESS, p)
        }
      )
      return { cancelled: false, transferId }
    }
  )
  safeHandle(IPC_CHANNELS.FILES_CANCEL, z.string().min(1), (transferId) => ({
    cancelled: cancelTransfer(transferId)
  }))

  // Interactive Shell
  safeHandle(IPC_CHANNELS.SHELL_START, deviceIdSchema, async (deviceId) => {
    const sessionId = await startShellSession(
      deviceId,
      (sid, data) => broadcastToWindows(IPC_CHANNELS.SHELL_DATA, { sessionId: sid, data }),
      (sid) => broadcastToWindows(IPC_CHANNELS.SHELL_EXIT, { sessionId: sid })
    )
    return { sessionId }
  })
  safeHandle(
    IPC_CHANNELS.SHELL_WRITE,
    z.object({ sessionId: z.string().min(1), data: z.string() }),
    ({ sessionId, data }) => ({ written: writeShellSession(sessionId, data) })
  )
  safeHandle(IPC_CHANNELS.SHELL_STOP, z.string().min(1), (sessionId) => ({
    stopped: stopShellSession(sessionId)
  }))

  // Live Logcat
  safeHandle(IPC_CHANNELS.LOGCAT_START, deviceIdSchema, async (deviceId) => {
    await startLogcat(deviceId, (entries) => {
      broadcastToWindows(IPC_CHANNELS.LOGCAT_BATCH, entries)
    })
    return { started: true }
  })
  safeHandle(IPC_CHANNELS.LOGCAT_STOP, null, () => {
    stopLogcat()
    return { stopped: true }
  })
  safeHandle(IPC_CHANNELS.LOGCAT_CLEAR, deviceIdSchema, async (deviceId) => {
    await clearDeviceLogcat(deviceId)
    return { cleared: true }
  })
  safeHandle(
    IPC_CHANNELS.LOGCAT_EXPORT,
    z.object({ content: z.string() }),
    async ({ content }) => {
      const res = await dialog.showSaveDialog({
        defaultPath: `logcat-${Date.now()}.log`,
        filters: [{ name: 'Log Files', extensions: ['log', 'txt'] }]
      })
      if (res.canceled || !res.filePath) return { saved: false, path: null }
      await writeFile(res.filePath, content, 'utf8')
      return { saved: true, path: res.filePath }
    }
  )

  // Keep unused imports referenced for Phase 2+ extensions
  void hostSchema
  void portSchema
}
