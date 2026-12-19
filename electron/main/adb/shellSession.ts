import { StringDecoder } from 'node:string_decoder'
import { randomUUID } from 'node:crypto'
import type { Duplex } from 'node:stream'
import { sessions as sessionManager } from '../sessions/manager'
import { captureDeviceConnection, getAdbClient } from './client'

interface ShellSession {
  id: string
  deviceId: string
  stream: Duplex
}

const sessions = new Map<string, ShellSession>()

export async function startShellSession(
  deviceId: string,
  onData: (sessionId: string, data: string) => void,
  onExit: (sessionId: string) => void
): Promise<string> {
  const assertConnection = captureDeviceConnection(deviceId)
  const stream = await getAdbClient().getDevice(deviceId).shell('')
  try { assertConnection() } catch (error) { stream.destroy(); throw error }
  const sessionId = `sh-${randomUUID().slice(0, 8)}`

  sessions.set(sessionId, { id: sessionId, deviceId, stream })

  sessionManager.register(sessionId, { deviceId, assertConnection, stop: () => { stopShellSession(sessionId); onExit(sessionId) } })
  const decoder = new StringDecoder('utf8')
  stream.on('data', (chunk: Buffer | string) => {
    const text = typeof chunk === 'string' ? chunk : decoder.write(chunk)
    onData(sessionId, text)
  })

  const handleClose = () => {
    if (sessions.has(sessionId)) {
      sessions.delete(sessionId)
      sessionManager.release(sessionId)
      onExit(sessionId)
    }
  }

  stream.on('close', handleClose)
  stream.on('end', handleClose)
  stream.on('error', handleClose)

  return sessionId
}

export function writeShellSession(sessionId: string, data: string): boolean {
  const session = sessions.get(sessionId)
  if (!session) return false
  if (session.stream.writableLength > 65536 || data.length > 65536) return false
  session.stream.write(data)
  return true
}

export function stopShellSession(sessionId: string): boolean {
  const session = sessions.get(sessionId)
  if (!session) return false
  try {
    session.stream.end()
    session.stream.destroy()
  } catch {
    // ignore
  }
  sessions.delete(sessionId)
  sessionManager.release(sessionId)
  return true
}

export function stopAllShellSessions(): void {
  for (const id of Array.from(sessions.keys())) {
    stopShellSession(id)
  }
}
