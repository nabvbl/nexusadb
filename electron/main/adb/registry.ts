import { randomUUID } from 'node:crypto'

export interface LiveConnection { id: string; type: string; generation: string }

export class DeviceRegistry {
  private readonly connections = new Map<string, LiveConnection>()

  set(id: string, value: { id: string; type: string }): void {
    const previous = this.connections.get(id)
    if (previous?.type === value.type) return
    this.connections.set(id, { ...value, generation: randomUUID() })
  }

  reconcile(devices: { id: string; type: string }[]) {
    const ids = new Set(devices.map(device => device.id))
    for (const id of this.connections.keys()) {
      if (!ids.has(id)) this.delete(id)
    }
    return devices.filter(device => {
      if (this.get(device.id)?.type === device.type) return false
      this.set(device.id, device)
      return true
    })
  }

  get(id: string) { return this.connections.get(id) }
  entries() { return this.connections.entries() }
  delete(id: string) { return this.connections.delete(id) }
  clear() { this.connections.clear() }

  capture(id: string, generation?: string): () => void {
    const connection = this.get(id)
    if (connection?.type !== 'device' || (generation && connection.generation !== generation)) {
      throw new Error('Device connection changed or is not authorized; refresh and review')
    }
    return () => {
      if (this.get(id) !== connection) throw new Error('Device connection changed; refresh and review')
    }
  }
}
