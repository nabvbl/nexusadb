import { connectionDiagnostic, deviceReference } from '../adb/diagnostics'

interface ManagedSession {
  deviceId: string
  assertConnection: () => void
  stop: () => void
}

export class SessionManager {
  private readonly active = new Map<string, ManagedSession>()

  register(id: string, session: ManagedSession): void {
    this.active.set(id, session)
  }

  release(id: string): void {
    this.active.delete(id)
  }

  reconcile(): void {
    for (const [id, session] of this.active) {
      try { session.assertConnection() } catch {
        this.active.delete(id)
        connectionDiagnostic('session-invalidated', { device: deviceReference(session.deviceId) })
        session.stop()
      }
    }
  }

  stopAll(): void {
    for (const [id, session] of this.active) {
      this.active.delete(id)
      session.stop()
    }
  }
}

export const sessions = new SessionManager()
