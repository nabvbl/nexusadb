export type IpcError = {
  code: string
  message: string
  details?: unknown
}

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: IpcError }

export type DeviceConnectionType = 'usb' | 'tcpip'

export type DeviceStatus =
  | 'device'
  | 'offline'
  | 'unauthorized'
  | 'recovery'
  | 'bootloader'
  | 'unknown'

export interface TrackedDevice {
  id: string
  status: DeviceStatus
  label: string
  connectionType: DeviceConnectionType
  host: string | null
  port: number
  model: string | null
  androidVersion: string | null
  sdkVersion: number | null
  lastConnectedAt: string | null
  connectionGeneration?: string
  isConnected: boolean
}

export interface ScrcpyPreset {
  id: string
  name: string
  maxSize: number | null
  bitRate: string | null
  maxFps: number | null
  turnScreenOff: boolean
  stayAwake: boolean
  extraFlags: string | null
}

export interface ScrcpyStatus {
  deviceId: string
  presetId: string | null
  presetName: string | null
  pid: number | null
  running: boolean
  startedAt: string | null
  error?: string
}

export type PackageTier = 'Recommended' | 'Advanced' | 'Expert' | 'Unsafe' | 'Unknown'
export type PackageState = 'enabled' | 'disabled' | 'uninstalled'

export interface PackageEntry {
  packageId: string
  state: PackageState
  isSystem: boolean
  listCategory: string | null
  description: string | null
  dependencies: string[]
  neededBy: string[]
  removalTier: PackageTier
  updatedAt: string | null
}

export interface UadSyncStatus {
  totalPackages: number
  lastSyncedAt: string | null
  sourceUrl: string
}

export interface ApkInspectResult {
  filePath: string
  packageName: string
  versionName: string | null
  versionCode: number | null
  minSdkVersion: number | null
  targetSdkVersion: number | null
  permissions: string[]
  applicationLabel: string | null
}

export interface SnapshotSummary {
  id: string
  deviceId: string
  name: string
  createdAt: string
  packageCount: number
}

export interface SnapshotRecord extends SnapshotSummary {
  deviceFingerprint?: string | null
  packages: Record<string, PackageState>
}

export interface SnapshotDiffItem {
  packageId: string
  savedState: PackageState | null
  currentState: PackageState | null
  changeType: 'unchanged' | 'changed' | 'added' | 'removed'
}

export interface MacroRecord {
  id: string
  name: string
  command: string
  category: string
  hotkey: string | null
}

export interface ActionLogRecord {
  id: number
  deviceId: string | null
  command: string
  status: 'ok' | 'error'
  output: string | null
  createdAt: string
}

export interface DeviceTelemetry {
  batteryLevel: number | null
  batteryTempC: number | null
  batteryStatus: string
  batteryVoltageMv: number | null
  batteryHealth: string
  memTotalMb: number | null
  memAvailableMb: number | null
  memUsedMb: number | null
  memUsedPercent: number | null
  screenWidth: number | null
  screenHeight: number | null
  overrideWidth: number | null
  overrideHeight: number | null
  densityDpi: number | null
  overrideDensityDpi: number | null
}

export interface RemoteFileEntry {
  name: string
  path: string
  isDirectory: boolean
  size: number
  modifiedAt: string
  permissions: string
}

export interface FileTransferProgress {
  transferId: string
  deviceId: string
  direction: 'upload' | 'download'
  remotePath: string
  localPath: string
  bytesTransferred: number
  totalBytes: number
  status: 'running' | 'completed' | 'cancelled' | 'error'
  error?: string
}

export type LogcatLevel = 'V' | 'D' | 'I' | 'W' | 'E' | 'F'

export interface LogcatEntry {
  id: number
  timestamp: string
  pid: number
  tid: number
  level: LogcatLevel
  tag: string
  message: string
}

export interface BinariesStatus {
  adbPath: string
  adbVersion: string | null
  adbFound: boolean
  scrcpyPath: string
  scrcpyVersion: string | null
  scrcpyFound: boolean
  adbServerRunning: boolean
}

export interface AppSettings {
  adbPath: string
  scrcpyPath: string
  uadListUrl: string
  telemetryIntervalMs: number
}

export type PowerAction = 'wake' | 'sleep' | 'power'
export type RebootMode = 'normal' | 'recovery' | 'bootloader'
export type PackageBatchAction = 'disable' | 'enable' | 'uninstall' | 'restore'

export interface HardwareInfo {
  model: string | null
  manufacturer: string | null
  serial: string | null
  cpuPlatform: string | null
  abi: string | null
  androidVersion: string | null
  sdkVersion: number | null
  buildId: string | null
  securityPatch: string | null
}

export interface ProcessEntry {
  pid: number
  user: string
  cpuPercent: number
  memPercent: number
  rssKb: number
  name: string
}

export interface PackagesProgressEvent {
  deviceId: string
  current: number
  total: number
  packageId: string
  action: PackageBatchAction
  status: 'ok' | 'error'
  message?: string
}

export const IPC_CHANNELS = {
  // Push events (Main -> Renderer)
  DEVICES_CHANGED: 'devices:changed',
  PACKAGES_PROGRESS: 'packages:progress',
  FILES_PROGRESS: 'files:progress',
  SCRCPY_STATUS: 'scrcpy:status',
  LOGCAT_BATCH: 'logcat:batch',
  SHELL_DATA: 'shell:data',
  SHELL_EXIT: 'shell:exit',

  // ADB & Device operations
  ADB_SECURITY_INSPECT: 'adb:securityInspect',
  ADB_PAIR: 'adb:pair',
  OPERATIONS_LIST: 'operations:list',
  ADB_LIST_DEVICES: 'adb:listDevices',
  ADB_RESTART_SERVER: 'adb:restartServer',
  ADB_TCPIP: 'adb:tcpip',
  ADB_CONNECT: 'adb:connect',
  ADB_DISCONNECT: 'adb:disconnect',
  ADB_SET_LABEL: 'adb:setLabel',
  ADB_REMOVE_SAVED: 'adb:removeSaved',
  ADB_POWER: 'adb:power',
  ADB_REBOOT: 'adb:reboot',
  ADB_TELEMETRY: 'adb:telemetry',
  ADB_SET_DISPLAY: 'adb:setDisplay',
  ADB_RESET_DISPLAY: 'adb:resetDisplay',
  ADB_RUN_SHELL: 'adb:runShell',
  ADB_HARDWARE_INFO: 'adb:hardwareInfo',
  ADB_KEYEVENT: 'adb:keyevent',
  ADB_SCREENSHOT: 'adb:screenshot',
  ADB_GET_ICON_BLACKLIST: 'adb:getIconBlacklist',
  ADB_SET_ICON_BLACKLIST: 'adb:setIconBlacklist',
  ADB_PROCESSES: 'adb:processes',
  ADB_FORCE_STOP: 'adb:forceStop',

  // Packages & UAD
  PACKAGE_DETAIL: 'packages:detail',
  PACKAGES_LIST: 'packages:list',
  PACKAGES_BATCH: 'packages:batch',
  UAD_SYNC: 'uad:sync',
  UAD_STATUS: 'uad:status',

  // APK
  APK_PICK_FILE: 'apk:pickFile',
  APK_INSPECT: 'apk:inspect',
  APK_INSTALL: 'apk:install',
  APK_PULL: 'apk:pull',

  // Snapshots
  SNAPSHOT_LIST: 'snapshot:list',
  SNAPSHOT_CREATE: 'snapshot:create',
  SNAPSHOT_DELETE: 'snapshot:delete',
  SNAPSHOT_DIFF: 'snapshot:diff',
  SNAPSHOT_RESTORE: 'snapshot:restore',

  // scrcpy
  SCRCPY_LIST_PRESETS: 'scrcpy:listPresets',
  SCRCPY_SAVE_PRESET: 'scrcpy:savePreset',
  SCRCPY_DELETE_PRESET: 'scrcpy:deletePreset',
  SCRCPY_LAUNCH: 'scrcpy:launch',
  SCRCPY_STOP: 'scrcpy:stop',
  SCRCPY_STATUS_ALL: 'scrcpy:statusAll',

  // Files
  FILES_LIST: 'files:list',
  FILES_MKDIR: 'files:mkdir',
  FILES_DELETE: 'files:delete',
  FILES_UPLOAD: 'files:upload',
  FILES_PICK_UPLOAD: 'files:pickUpload',
  FILES_DOWNLOAD: 'files:download',
  FILES_CANCEL: 'files:cancel',
  FILES_SHOW_IN_FOLDER: 'files:showInFolder',

  // Shell & Logcat
  SHELL_START: 'shell:start',
  SHELL_WRITE: 'shell:write',
  SHELL_RESIZE: 'shell:resize',
  SHELL_STOP: 'shell:stop',
  LOGCAT_START: 'logcat:start',
  LOGCAT_STOP: 'logcat:stop',
  LOGCAT_CLEAR: 'logcat:clear',
  LOGCAT_EXPORT: 'logcat:export',

  // Macros, Settings, Logs, Binaries
  MACROS_LIST: 'macros:list',
  MACROS_SAVE: 'macros:save',
  MACROS_DELETE: 'macros:delete',
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  LOGS_LIST: 'logs:list',
  LOGS_EXPORT: 'logs:export',
  LOGS_CLEAR: 'logs:clear',
  BINARIES_CHECK: 'binaries:check',
  BINARIES_PICK: 'binaries:pick'
} as const
