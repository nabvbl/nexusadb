import { appendFileSync, existsSync, renameSync, statSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'

let path: string | undefined
const salt = randomUUID()
export function initializeConnectionDiagnostics(directory: string) {
  path = join(directory, 'connection-diagnostics.jsonl')
}
export function deviceReference(id: string) {
  return createHash('sha256').update(salt + id).digest('hex').slice(0, 12)
}
export function connectionDiagnostic(event: string, fields: Record<string, unknown> = {}) {
  if (!path) return
  try {
    if (existsSync(path) && statSync(path).size >= 2 * 1024 * 1024) renameSync(path, path + '.previous')
    appendFileSync(path, JSON.stringify({ at: new Date().toISOString(), event, ...fields }) + '\n')
  } catch (error) {
    console.warn('Connection diagnostics write failed', (error as NodeJS.ErrnoException).code)
  }
}
export function errorCategory(error: unknown): string {
  const code = (error as NodeJS.ErrnoException)?.code
  if (typeof code === 'string' && /^[A-Z_0-9]+$/.test(code)) return code
  const message = error instanceof Error ? error.message : ''
  if (/timeout|timed out/i.test(message)) return 'timeout'
  if (/connection changed/i.test(message)) return 'generation-changed'
  if (/closed|EOF/i.test(message)) return 'closed'
  return 'operation-error'
}
