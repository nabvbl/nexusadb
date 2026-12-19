import { randomUUID } from 'node:crypto'
import type {
  ActionLogRecord,
  AppSettings,
  DeviceConnectionType,
  MacroRecord,
  PackageState,
  PackageTier,
  ScrcpyPreset,
  SnapshotDiffItem,
  SnapshotRecord,
  SnapshotSummary,
  UadSyncStatus
} from '../../../src/shared/types'
import { getDb, runInTransaction } from './index'

export interface SavedDeviceRow {
  id: string
  label: string
  connectionType: DeviceConnectionType
  host: string | null
  port: number
  model: string | null
  androidVersion: string | null
  sdkVersion: number | null
  lastConnectedAt: string | null
}

export interface CatalogPackageRow {
  packageId: string
  listCategory: string | null
  description: string | null
  dependencies: string[]
  neededBy: string[]
  removalTier: PackageTier
  updatedAt: string | null
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export const devicesRepo = {
  listAll(): SavedDeviceRow[] {
    const rows = getDb()
      .prepare(
        `SELECT id, label, connection_type, host, port, model, android_version, sdk_version, last_connected_at
         FROM devices ORDER BY last_connected_at DESC, label ASC`
      )
      .all() as Array<Record<string, unknown>>

    return rows.map((r) => ({
      id: String(r.id),
      label: String(r.label),
      connectionType: (r.connection_type === 'tcpip' ? 'tcpip' : 'usb') as DeviceConnectionType,
      host: r.host ? String(r.host) : null,
      port: typeof r.port === 'number' ? r.port : 5555,
      model: r.model ? String(r.model) : null,
      androidVersion: r.android_version ? String(r.android_version) : null,
      sdkVersion: typeof r.sdk_version === 'number' ? r.sdk_version : null,
      lastConnectedAt: r.last_connected_at ? String(r.last_connected_at) : null
    }))
  },

  getById(id: string): SavedDeviceRow | null {
    const r = getDb()
      .prepare(
        `SELECT id, label, connection_type, host, port, model, android_version, sdk_version, last_connected_at
         FROM devices WHERE id = ?`
      )
      .get(id) as Record<string, unknown> | undefined
    if (!r) return null
    return {
      id: String(r.id),
      label: String(r.label),
      connectionType: (r.connection_type === 'tcpip' ? 'tcpip' : 'usb') as DeviceConnectionType,
      host: r.host ? String(r.host) : null,
      port: typeof r.port === 'number' ? r.port : 5555,
      model: r.model ? String(r.model) : null,
      androidVersion: r.android_version ? String(r.android_version) : null,
      sdkVersion: typeof r.sdk_version === 'number' ? r.sdk_version : null,
      lastConnectedAt: r.last_connected_at ? String(r.last_connected_at) : null
    }
  },

  upsert(device: Partial<SavedDeviceRow> & { id: string; connectionType: DeviceConnectionType }): void {
    const existing = this.getById(device.id)
    const label = device.label ?? existing?.label ?? device.model ?? device.id
    const host = device.host !== undefined ? device.host : (existing?.host ?? null)
    const port = device.port ?? existing?.port ?? 5555
    const model = device.model !== undefined ? device.model : (existing?.model ?? null)
    const androidVersion =
      device.androidVersion !== undefined ? device.androidVersion : (existing?.androidVersion ?? null)
    const sdkVersion =
      device.sdkVersion !== undefined ? device.sdkVersion : (existing?.sdkVersion ?? null)
    const lastConnectedAt = device.lastConnectedAt ?? new Date().toISOString()

    getDb()
      .prepare(
        `INSERT INTO devices (id, label, connection_type, host, port, model, android_version, sdk_version, last_connected_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           label = COALESCE(NULLIF(excluded.label, ''), devices.label),
           connection_type = excluded.connection_type,
           host = COALESCE(excluded.host, devices.host),
           port = excluded.port,
           model = COALESCE(excluded.model, devices.model),
           android_version = COALESCE(excluded.android_version, devices.android_version),
           sdk_version = COALESCE(excluded.sdk_version, devices.sdk_version),
           last_connected_at = excluded.last_connected_at`
      )
      .run(
        device.id,
        label,
        device.connectionType,
        host,
        port,
        model,
        androidVersion,
        sdkVersion,
        lastConnectedAt
      )
  },

  setLabel(id: string, label: string): void {
    getDb().prepare('UPDATE devices SET label = ? WHERE id = ?').run(label, id)
  },

  remove(id: string): void {
    getDb().prepare('DELETE FROM devices WHERE id = ?').run(id)
  }
}

export const presetsRepo = {
  list(): ScrcpyPreset[] {
    const rows = getDb()
      .prepare(
        `SELECT id, name, max_size, bit_rate, max_fps, turn_screen_off, stay_awake, extra_flags
         FROM scrcpy_presets ORDER BY name ASC`
      )
      .all() as Array<Record<string, unknown>>

    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      maxSize: typeof r.max_size === 'number' ? r.max_size : null,
      bitRate: r.bit_rate ? String(r.bit_rate) : null,
      maxFps: typeof r.max_fps === 'number' ? r.max_fps : null,
      turnScreenOff: Boolean(r.turn_screen_off),
      stayAwake: Boolean(r.stay_awake),
      extraFlags: r.extra_flags ? String(r.extra_flags) : null
    }))
  },

  getById(id: string): ScrcpyPreset | null {
    const r = getDb()
      .prepare(
        `SELECT id, name, max_size, bit_rate, max_fps, turn_screen_off, stay_awake, extra_flags
         FROM scrcpy_presets WHERE id = ?`
      )
      .get(id) as Record<string, unknown> | undefined
    if (!r) return null
    return {
      id: String(r.id),
      name: String(r.name),
      maxSize: typeof r.max_size === 'number' ? r.max_size : null,
      bitRate: r.bit_rate ? String(r.bit_rate) : null,
      maxFps: typeof r.max_fps === 'number' ? r.max_fps : null,
      turnScreenOff: Boolean(r.turn_screen_off),
      stayAwake: Boolean(r.stay_awake),
      extraFlags: r.extra_flags ? String(r.extra_flags) : null
    }
  },

  save(input: Omit<ScrcpyPreset, 'id'> & { id?: string }): ScrcpyPreset {
    const id = input.id ?? `preset-${randomUUID().slice(0, 8)}`
    getDb()
      .prepare(
        `INSERT INTO scrcpy_presets (id, name, max_size, bit_rate, max_fps, turn_screen_off, stay_awake, extra_flags)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           max_size = excluded.max_size,
           bit_rate = excluded.bit_rate,
           max_fps = excluded.max_fps,
           turn_screen_off = excluded.turn_screen_off,
           stay_awake = excluded.stay_awake,
           extra_flags = excluded.extra_flags`
      )
      .run(
        id,
        input.name,
        input.maxSize,
        input.bitRate,
        input.maxFps,
        input.turnScreenOff ? 1 : 0,
        input.stayAwake ? 1 : 0,
        input.extraFlags
      )
    return { ...input, id }
  },

  delete(id: string): void {
    getDb().prepare('DELETE FROM scrcpy_presets WHERE id = ?').run(id)
  }
}

export const catalogRepo = {
  replaceAll(
    entries: Array<{
      packageId: string
      listCategory: string
      description: string
      dependencies: string[]
      neededBy: string[]
      removalTier: PackageTier
    }>
  ): number {
    const now = new Date().toISOString()
    return runInTransaction((db) => {
      db.prepare('DELETE FROM package_catalog').run()
      const stmt = db.prepare(`
        INSERT INTO package_catalog (package_id, list_category, description, dependencies_json, needed_by_json, removal_tier, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      for (const e of entries) {
        stmt.run(
          e.packageId,
          e.listCategory,
          e.description,
          JSON.stringify(e.dependencies),
          JSON.stringify(e.neededBy),
          e.removalTier,
          now
        )
      }
      return entries.length
    })
  },

  getAllMap(): Map<string, CatalogPackageRow> {
    const rows = getDb()
      .prepare(
        `SELECT package_id, list_category, description, dependencies_json, needed_by_json, removal_tier, updated_at
         FROM package_catalog`
      )
      .all() as Array<Record<string, unknown>>

    const map = new Map<string, CatalogPackageRow>()
    for (const r of rows) {
      const pkgId = String(r.package_id)
      map.set(pkgId.toLowerCase(), {
        packageId: pkgId,
        listCategory: r.list_category ? String(r.list_category) : null,
        description: r.description ? String(r.description) : null,
        dependencies: safeJsonParse<string[]>(r.dependencies_json as string, []),
        neededBy: safeJsonParse<string[]>(r.needed_by_json as string, []),
        removalTier: (r.removal_tier as PackageTier) ?? 'Unknown',
        updatedAt: r.updated_at ? String(r.updated_at) : null
      })
    }
    return map
  },

  getStatus(sourceUrl: string): UadSyncStatus {
    const row = getDb()
      .prepare('SELECT COUNT(*) AS cnt, MAX(updated_at) AS last_sync FROM package_catalog')
      .get() as { cnt?: number; last_sync?: string | null } | undefined

    return {
      totalPackages: Number(row?.cnt ?? 0),
      lastSyncedAt: row?.last_sync ? String(row.last_sync) : null,
      sourceUrl
    }
  }
}

export const snapshotsRepo = {
  listByDevice(deviceId?: string): SnapshotSummary[] {
    const rows = (
      deviceId
        ? getDb()
            .prepare(
              `SELECT id, device_id, name, created_at, packages_state_json
               FROM snapshots WHERE device_id = ? ORDER BY created_at DESC`
            )
            .all(deviceId)
        : getDb()
            .prepare(
              `SELECT id, device_id, name, created_at, packages_state_json
               FROM snapshots ORDER BY created_at DESC`
            )
            .all()
    ) as Array<Record<string, unknown>>

    return rows.map((r) => {
      const map = safeJsonParse<Record<string, PackageState>>(r.packages_state_json as string, {})
      return {
        id: String(r.id),
        deviceId: String(r.device_id),
        name: String(r.name),
        createdAt: String(r.created_at),
        packageCount: Object.keys(map).length
      }
    })
  },

  getById(id: string): SnapshotRecord | null {
    const r = getDb()
      .prepare(
        `SELECT id, device_id, name, created_at, packages_state_json, device_fingerprint
         FROM snapshots WHERE id = ?`
      )
      .get(id) as Record<string, unknown> | undefined
    if (!r) return null
    const packages = safeJsonParse<Record<string, PackageState>>(r.packages_state_json as string, {})
    return {
      id: String(r.id),
      deviceId: String(r.device_id),
      name: String(r.name),
      createdAt: String(r.created_at),
      packageCount: Object.keys(packages).length,
      deviceFingerprint: r.device_fingerprint ? String(r.device_fingerprint) : null,
      packages
    }
  },

  create(deviceId: string, name: string, packages: Record<string, PackageState>, deviceFingerprint: string | null = null): SnapshotRecord {
    const id = `snap-${randomUUID().slice(0, 8)}`
    const createdAt = new Date().toISOString()
    getDb()
      .prepare(
        `INSERT INTO snapshots (id, device_id, name, created_at, packages_state_json, device_fingerprint)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, deviceId, name, createdAt, JSON.stringify(packages), deviceFingerprint)

    return {
      id,
      deviceId,
      name,
      createdAt,
      packageCount: Object.keys(packages).length,
      deviceFingerprint,
      packages
    }
  },

  delete(id: string): void {
    getDb().prepare('DELETE FROM snapshots WHERE id = ?').run(id)
  }
}

export function computeSnapshotDiff(
  saved: Record<string, PackageState>,
  current: Record<string, PackageState>
): SnapshotDiffItem[] {
  const allKeys = new Set([...Object.keys(saved), ...Object.keys(current)])
  const items: SnapshotDiffItem[] = []

  for (const packageId of Array.from(allKeys).sort()) {
    const savedState = saved[packageId] ?? null
    const currentState = current[packageId] ?? null
    let changeType: SnapshotDiffItem['changeType'] = 'unchanged'
    if (savedState === null && currentState !== null) {
      changeType = 'added'
    } else if (savedState !== null && currentState === null) {
      changeType = 'removed'
    } else if (savedState !== currentState) {
      changeType = 'changed'
    }
    items.push({ packageId, savedState, currentState, changeType })
  }

  return items
}

export const macrosRepo = {
  list(): MacroRecord[] {
    const rows = getDb()
      .prepare('SELECT id, name, command, category, hotkey FROM macros ORDER BY category ASC, name ASC')
      .all() as Array<Record<string, unknown>>

    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      command: String(r.command),
      category: String(r.category ?? 'general'),
      hotkey: r.hotkey ? String(r.hotkey) : null
    }))
  },

  save(input: Omit<MacroRecord, 'id'> & { id?: string }): MacroRecord {
    const id = input.id ?? `macro-${randomUUID().slice(0, 8)}`
    getDb()
      .prepare(
        `INSERT INTO macros (id, name, command, category, hotkey)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           command = excluded.command,
           category = excluded.category,
           hotkey = excluded.hotkey`
      )
      .run(id, input.name, input.command, input.category, input.hotkey ?? null)

    return {
      id,
      name: input.name,
      command: input.command,
      category: input.category,
      hotkey: input.hotkey ?? null
    }
  },

  delete(id: string): void {
    getDb().prepare('DELETE FROM macros WHERE id = ?').run(id)
  }
}

export const logsRepo = {
  add(entry: { deviceId?: string | null; command: string; status: 'ok' | 'error'; output?: string | null }): void {
    getDb()
      .prepare(
        `INSERT INTO action_logs (device_id, command, status, output, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        entry.deviceId ?? null,
        entry.command,
        entry.status,
        entry.output ? entry.output.slice(0, 4000) : null,
        new Date().toISOString()
      )
    getDb().exec('DELETE FROM action_logs WHERE id <= (SELECT MAX(id) - 10000 FROM action_logs)')
  },

  list(limit = 200, statusFilter?: 'ok' | 'error', search?: string): ActionLogRecord[] {
    const clauses: string[] = []
    const params: unknown[] = []
    if (statusFilter) {
      clauses.push('status = ?')
      params.push(statusFilter)
    }
    if (search && search.trim()) {
      clauses.push('(command LIKE ? OR output LIKE ? OR device_id LIKE ?)')
      const q = `%${search.trim()}%`
      params.push(q, q, q)
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    params.push(Math.min(Math.max(1, limit), 1000))

    const rows = getDb()
      .prepare(
        `SELECT id, device_id, command, status, output, created_at
         FROM action_logs ${where} ORDER BY id DESC LIMIT ?`
      )
      .all(...params) as Array<Record<string, unknown>>

    return rows.map((r) => ({
      id: Number(r.id),
      deviceId: r.device_id ? String(r.device_id) : null,
      command: String(r.command),
      status: r.status === 'error' ? 'error' : 'ok',
      output: r.output ? String(r.output) : null,
      createdAt: String(r.created_at)
    }))
  },

  clear(): void {
    getDb().prepare('DELETE FROM action_logs').run()
  }
}

export const settingsRepo = {
  getAll(): AppSettings {
    const rows = getDb().prepare('SELECT key, value FROM app_settings').all() as Array<{
      key: string
      value: string
    }>
    const map = new Map(rows.map((r) => [r.key, r.value]))
    const interval = Number(map.get('telemetryIntervalMs') ?? '4000')
    return {
      adbPath: map.get('adbPath') ?? '',
      scrcpyPath: map.get('scrcpyPath') ?? '',
      uadListUrl:
        map.get('uadListUrl') ??
        'https://raw.githubusercontent.com/Universal-Debloater-Alliance/universal-android-debloater-next-generation/main/resources/assets/uad_lists.json',
      telemetryIntervalMs: Number.isFinite(interval) && interval >= 1500 ? interval : 4000
    }
  },

  update(patch: Partial<AppSettings>): AppSettings {
    const stmt = getDb().prepare(
      `INSERT INTO app_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    if (patch.adbPath !== undefined) stmt.run('adbPath', patch.adbPath)
    if (patch.scrcpyPath !== undefined) stmt.run('scrcpyPath', patch.scrcpyPath)
    if (patch.uadListUrl !== undefined) stmt.run('uadListUrl', patch.uadListUrl)
    if (patch.telemetryIntervalMs !== undefined) {
      stmt.run('telemetryIntervalMs', String(patch.telemetryIntervalMs))
    }
    return this.getAll()
  }
}
