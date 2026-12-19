import type { IpcResult } from '../../src/shared/types'

export interface NexusBridge {
  invoke<T = unknown>(channel: string, payload?: unknown): Promise<IpcResult<T>>
  subscribe<T = unknown>(channel: string, listener: (data: T) => void): () => void
}

declare global {
  interface Window {
    nexus: NexusBridge
  }
}
