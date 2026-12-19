import { create } from 'zustand'
import type { ScrcpyStatus, TrackedDevice } from '@shared/types'

export type NavPage = 'dashboard' | 'apps' | 'snapshots' | 'files' | 'console' | 'settings' | 'intelligence' | 'devices' | 'debloat' | 'mirror' | 'operations' | 'logcat' | 'automation' | 'install'

export interface ToastItem {
  id: string
  title: string
  description?: string
  variant: 'info' | 'success' | 'warning' | 'error'
  action?: {
    label: string
    onClick: () => void
  }
}

interface DeviceStoreState {
  devices: TrackedDevice[]
  activeDeviceId: string | null
  adbServerRunning: boolean
  activePage: NavPage
  scrcpyStatuses: Record<string, ScrcpyStatus>
  batchQueue: string[]
  toasts: ToastItem[]
  commandPaletteOpen: boolean
  connectModalOpen: boolean

  setDevicesState: (devices: TrackedDevice[], serverRunning: boolean) => void
  setActiveDeviceId: (id: string | null) => void
  setActivePage: (page: NavPage) => void
  setScrcpyStatus: (status: ScrcpyStatus) => void
  setAllScrcpyStatuses: (statuses: ScrcpyStatus[]) => void
  toggleBatchPackage: (packageId: string) => void
  setBatchQueue: (packageIds: string[]) => void
  clearBatchQueue: () => void
  pushToast: (toast: Omit<ToastItem, 'id'>) => void
  dismissToast: (id: string) => void
  setCommandPaletteOpen: (open: boolean) => void
  setConnectModalOpen: (open: boolean) => void
}

export const useDeviceStore = create<DeviceStoreState>((set) => ({
  devices: [],
  activeDeviceId: null,
  adbServerRunning: false,
  activePage: 'dashboard',
  scrcpyStatuses: {},
  batchQueue: [],
  toasts: [],
  commandPaletteOpen: false,
  connectModalOpen: false,

  setDevicesState: (devices, serverRunning) =>
    set((state) => {
      let nextActiveId = state.activeDeviceId
      const stillExists = nextActiveId && devices.some((d) => d.id === nextActiveId)
      if (!stillExists) {
        const online = devices.find((d) => d.isConnected && d.status === 'device')
        const anyConnected = devices.find((d) => d.isConnected)
        nextActiveId = online?.id ?? anyConnected?.id ?? devices[0]?.id ?? null
      }
      const online = devices.some(d => d.id === nextActiveId && d.status === 'device' && d.isConnected)
      return { devices, adbServerRunning: serverRunning, activeDeviceId: nextActiveId,
        batchQueue: nextActiveId === state.activeDeviceId && online && devices.find(d => d.id === nextActiveId)?.connectionGeneration === state.devices.find(d => d.id === nextActiveId)?.connectionGeneration ? state.batchQueue : [] }
    }),

  setActiveDeviceId: (id) => set(state => ({ activeDeviceId: id, batchQueue: id === state.activeDeviceId ? state.batchQueue : [] })),
  setActivePage: (page) => set({ activePage: page }),

  setScrcpyStatus: (status) =>
    set((state) => ({
      scrcpyStatuses: {
        ...state.scrcpyStatuses,
        [status.deviceId]: status
      }
    })),

  setAllScrcpyStatuses: (statuses) =>
    set(() => {
      const next: Record<string, ScrcpyStatus> = {}
      for (const s of statuses) {
        next[s.deviceId] = s
      }
      return { scrcpyStatuses: next }
    }),

  toggleBatchPackage: (packageId) =>
    set((state) => {
      const exists = state.batchQueue.includes(packageId)
      return {
        batchQueue: exists
          ? state.batchQueue.filter((id) => id !== packageId)
          : [...state.batchQueue, packageId]
      }
    }),

  setBatchQueue: (packageIds) => set({ batchQueue: packageIds }),
  clearBatchQueue: () => set({ batchQueue: [] }),

  pushToast: (toast) =>
    set((state) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
      }, 4500)
      return { toasts: [...state.toasts.slice(-4), { ...toast, id }] }
    }),

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setConnectModalOpen: (open) => set({ connectModalOpen: open })
}))
