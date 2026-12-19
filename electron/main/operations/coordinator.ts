import { randomUUID } from 'node:crypto'
import { getDb } from '../db'

interface Ledger {
  start(id: string, deviceId: string, kind: string): void
  finish(id: string, outcome: string, detail: string): void
}
const sqliteLedger: Ledger = {
  start(id, deviceId, kind) {
    getDb().prepare('INSERT INTO operation_ledger (id,device_id,kind,started_at,outcome) VALUES (?,?,?,?,?)')
      .run(id, deviceId, kind, new Date().toISOString(), 'running')
  },
  finish(id, outcome, detail) {
    getDb().prepare('UPDATE operation_ledger SET ended_at=?,outcome=?,detail=? WHERE id=?')
      .run(new Date().toISOString(), outcome, detail, id)
  }
}
export function listOperations() {
  return getDb().prepare('SELECT id,device_id AS deviceId,kind,started_at AS startedAt,ended_at AS endedAt,outcome,detail FROM operation_ledger ORDER BY started_at DESC LIMIT 300').all()
}
export class OperationCoordinator {
  private readonly active = new Set<string>()

  constructor(private readonly ledger?: Ledger) {}
  async run<T>(deviceId: string, operation: () => Promise<T>, kind = 'Package change'): Promise<T> {
    if (this.active.has(deviceId)) throw new Error('Another device operation is in progress')
    this.active.add(deviceId)
    const id = randomUUID()
    try {
      this.ledger?.start(id, deviceId, kind)
      const result = await operation()
      const counts = result as { failed?: number; succeeded?: number } | null
      this.ledger?.finish(id, counts?.failed ? 'partial' : 'completed',
        counts?.failed !== undefined ? JSON.stringify(counts) : '')
      return result
    } catch (error) {
      this.ledger?.finish(id, 'unknown', 'Operation interrupted or failed; reconcile device state')
      throw error
    } finally {
      this.active.delete(deviceId)
    }
  }
}

export const packageOperations = new OperationCoordinator(sqliteLedger)
