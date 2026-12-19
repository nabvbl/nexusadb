import type { IpcResult } from '@shared/types'

export async function ipcInvoke<T>(channel: string, payload?: unknown): Promise<T> {
  const res = (await window.nexus.invoke<T>(channel, payload)) as IpcResult<T>
  if (!res.ok) {
    throw new Error(res.error.message || 'IPC request failed')
  }
  return res.data
}

export function ipcSubscribe<T>(channel: string, listener: (data: T) => void): () => void {
  return window.nexus.subscribe<T>(channel, listener)
}
