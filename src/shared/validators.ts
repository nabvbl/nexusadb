import { z } from 'zod'

export const PACKAGE_ID_REGEX = /^[a-zA-Z0-9._-]+$/
export const HOST_REGEX = /^[a-zA-Z0-9._:-]+$/

export const packageIdSchema = z
  .string()
  .trim()
  .min(1, 'Package ID is required')
  .max(255)
  .regex(PACKAGE_ID_REGEX, 'Invalid Android package ID format')

export const deviceIdSchema = z
  .string()
  .trim()
  .min(1, 'Device ID is required')
  .max(255)
  .refine((v) => !/[\0\r\n]/.test(v), 'Invalid device ID')

export const hostSchema = z
  .string()
  .trim()
  .min(1, 'Host is required')
  .max(255)
  .regex(HOST_REGEX, 'Invalid host or IP address')

export const portSchema = z.coerce.number().int().min(1).max(65535)

export const tcpipConnectSchema = z.object({
  host: hostSchema,
  port: portSchema.default(5555),
  label: z.string().trim().max(80).optional()
})

export const tcpipEnableSchema = z.object({
  deviceId: deviceIdSchema,
  port: portSchema.default(5555)
})

export const setLabelSchema = z.object({
  deviceId: deviceIdSchema,
  label: z.string().trim().min(1).max(80)
})

export const powerActionSchema = z.object({
  deviceId: deviceIdSchema,
  action: z.enum(['wake', 'sleep', 'power'])
})

export const rebootSchema = z.object({
  deviceId: deviceIdSchema,
  mode: z.enum(['normal', 'recovery', 'bootloader'])
})

export const displayOverrideSchema = z.object({
  deviceId: deviceIdSchema,
  width: z.coerce.number().int().min(240).max(7680).nullable().optional(),
  height: z.coerce.number().int().min(240).max(7680).nullable().optional(),
  density: z.coerce.number().int().min(72).max(1200).nullable().optional()
})

export const packageBatchSchema = z.object({
  deviceId: deviceIdSchema,
  connectionGeneration: z.string().uuid(),
  packageIds: z.array(packageIdSchema).min(1).max(500),
  action: z.enum(['disable', 'enable', 'uninstall', 'restore'])
})

export const scrcpyPresetSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(80),
  maxSize: z.coerce.number().int().min(240).max(4096).nullable(),
  bitRate: z
    .string()
    .trim()
    .regex(/^\d+[KkMm]?$/, 'Bitrate must look like 8M, 4000K, etc.')
    .nullable(),
  maxFps: z.coerce.number().int().min(1).max(240).nullable(),
  turnScreenOff: z.boolean(),
  stayAwake: z.boolean(),
  extraFlags: z.string().trim().max(500).nullable()
})

export const scrcpyLaunchSchema = z.object({
  deviceId: deviceIdSchema,
  presetId: z.string().trim().min(1),
  recordVideo: z.boolean().optional(),
  customArgs: z.string().trim().max(500).nullable().optional()
})

export const keyeventSchema = z.object({
  deviceId: deviceIdSchema,
  keyCode: z.coerce.number().int().min(1).max(300)
})

export const iconBlacklistSchema = z.object({
  deviceId: deviceIdSchema,
  icons: z.array(z.string().regex(/^[a-zA-Z0-9_]+$/))
})

export const forceStopSchema = z.object({
  deviceId: deviceIdSchema,
  packageId: packageIdSchema
})

export const snapshotCreateSchema = z.object({
  deviceId: deviceIdSchema,
  name: z.string().trim().min(1).max(100)
})

export const snapshotRestoreSchema = z.object({
  deviceId: deviceIdSchema,
  connectionGeneration: z.string().uuid(),
  snapshotId: z.string().trim().min(1),
  packageIds: z.array(packageIdSchema).optional()
})

export const macroSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(80),
  command: z.string().trim().min(1).max(1000),
  category: z.string().trim().min(1).max(40).default('general'),
  hotkey: z.string().trim().max(32).nullable().optional()
})

export const settingsUpdateSchema = z.object({
  adbPath: z.string().trim().max(500).optional(),
  scrcpyPath: z.string().trim().max(500).optional(),
  uadListUrl: z.string().trim().url().max(500).optional(),
  telemetryIntervalMs: z.coerce.number().int().min(1500).max(60000).optional()
})

export const uadEntrySchema = z
  .object({
    list: z.string().optional().default('Misc'),
    description: z.string().optional().default(''),
    dependencies: z.array(z.string()).nullable().optional(),
    neededBy: z.array(z.string()).nullable().optional(),
    labels: z.array(z.string()).nullable().optional(),
    removal: z.enum(['Recommended', 'Advanced', 'Expert', 'Unsafe']).optional().default('Expert')
  })
  .passthrough()

export const uadListSchema = z.record(z.string(), uadEntrySchema)

/**
 * Sanitize an Android POSIX remote path.
 * Rejects null bytes, control chars, and path traversal outside normalized POSIX structure.
 */
export function sanitizeRemotePath(rawPath: string): string {
  if (!rawPath || typeof rawPath !== 'string') {
    throw new Error('Remote path is required')
  }
  if (/[\0\r\n\t]/.test(rawPath)) {
    throw new Error('Remote path contains invalid control characters')
  }
  const normalized = rawPath.replace(/\\/g, '/').replace(/\/+/g, '/')
  if (!normalized.startsWith('/')) {
    throw new Error('Remote path must be absolute (start with /)')
  }
  const parts = normalized.split('/').filter((segment) => segment.length > 0 && segment !== '.')
  const resolved: string[] = []
  for (const part of parts) {
    if (part === '..') {
      resolved.pop()
    } else {
      resolved.push(part)
    }
  }
  return '/' + resolved.join('/')
}

/**
 * Safely quote a string for POSIX sh execution on Android (`adb shell`).
 */
export function quoteShellArg(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`
}

const FORBIDDEN_FLAG_TOKENS = /[;&|`$<>()\n\r\0]/

/**
 * Tokenize scrcpy extra flags safely without invoking a shell.
 */
export function tokenizeExtraFlags(raw: string | null | undefined): string[] {
  if (!raw || !raw.trim()) return []
  if (FORBIDDEN_FLAG_TOKENS.test(raw)) {
    throw new Error('Extra flags contain forbidden shell metacharacters')
  }
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (quote) {
    throw new Error('Unclosed quote in extra flags')
  }
  if (current.length > 0) {
    tokens.push(current)
  }
  return tokens
}
