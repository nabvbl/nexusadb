import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS, type IpcResult } from '../../src/shared/types'

const events = new Set<string>([
  IPC_CHANNELS.DEVICES_CHANGED, IPC_CHANNELS.PACKAGES_PROGRESS,
  IPC_CHANNELS.FILES_PROGRESS, IPC_CHANNELS.SCRCPY_STATUS,
  IPC_CHANNELS.LOGCAT_BATCH, IPC_CHANNELS.SHELL_DATA, IPC_CHANNELS.SHELL_EXIT
])
const requests = new Set<string>(Object.values(IPC_CHANNELS).filter(channel => !events.has(channel)))

function invoke<T = unknown>(channel: string, payload?: unknown): Promise<IpcResult<T>> {
  if (!requests.has(channel)) throw new Error('Unsupported IPC request')
  return ipcRenderer.invoke(channel, payload) as Promise<IpcResult<T>>
}

function subscribe<T = unknown>(channel: string, listener: (data: T) => void): () => void {
  if (!events.has(channel)) throw new Error('Unsupported IPC event')
  const wrapped = (_event: Electron.IpcRendererEvent, data: T): void => {
    listener(data)
  }
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

contextBridge.exposeInMainWorld('nexus', {
  invoke,
  subscribe
})
