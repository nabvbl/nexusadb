import { pathToFileURL } from 'node:url'
import { join } from 'node:path'

export function isTrustedRendererUrl(url: string, expected: string): boolean {
  try {
    return new URL(url).href === new URL(expected).href
  } catch {
    return false
  }
}

export function rendererUrl(): string {
  return process.env.ELECTRON_RENDERER_URL || pathToFileURL(join(__dirname, '../renderer/index.html')).href
}
