import type { PackageTier, UadSyncStatus } from '../../../src/shared/types'
import { uadListSchema } from '../../../src/shared/validators'
import { catalogRepo, settingsRepo } from '../db/repositories'

export interface ParsedUadEntry {
  packageId: string
  listCategory: string
  description: string
  dependencies: string[]
  neededBy: string[]
  removalTier: PackageTier
}

export function parseUadListJson(raw: unknown): ParsedUadEntry[] {
  const parsed = uadListSchema.parse(raw)
  const entries: ParsedUadEntry[] = []

  for (const [packageId, info] of Object.entries(parsed)) {
    if (!packageId.trim()) continue
    entries.push({
      packageId: packageId.trim(),
      listCategory: info.list ?? 'Misc',
      description: info.description ?? '',
      dependencies: Array.isArray(info.dependencies) ? info.dependencies : [],
      neededBy: Array.isArray(info.neededBy) ? info.neededBy : [],
      removalTier: info.removal ?? 'Expert'
    })
  }

  return entries
}

export async function syncUadCatalog(): Promise<UadSyncStatus> {
  const settings = settingsRepo.getAll()
  const url = settings.uadListUrl
  const source = new URL(url)
  if (source.protocol !== 'https:' || source.hostname !== 'raw.githubusercontent.com' ||
      !source.pathname.startsWith('/Universal-Debloater-Alliance/universal-android-debloater-next-generation/')) {
    throw new Error('Catalog must use the trusted UAD-ng repository')
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)

  try {
    const response = await fetch(url, {
      signal: controller.signal, redirect: 'error',
      headers: { Accept: 'application/json' }
    })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching UAD list`)
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error('Empty catalog response')
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 16 * 1024 * 1024) throw new Error('Catalog too large')
        chunks.push(value)
      }
    } finally { await reader.cancel() }
    const json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
    const entries = parseUadListJson(json)
    if (!entries.length || entries.length > 50000) throw new Error('Invalid catalog size')
    catalogRepo.replaceAll(entries)
    return catalogRepo.getStatus(url)
  } finally {
    clearTimeout(timer)
  }
}
