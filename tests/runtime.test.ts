import { describe, expect, it } from 'vitest'
import { PassThrough } from 'node:stream'
import { createServer } from 'node:net'
import { isTrustedRendererUrl } from '../electron/main/ipc/trust'
import { probeAdbServer, readStreamToString } from '../electron/main/adb/client'

describe('renderer trust', () => {
  it('only accepts the exact application URL', () => {
    const expected = 'file:///C:/NexusADB/index.html'
    expect(isTrustedRendererUrl(expected, expected)).toBe(true)
    expect(isTrustedRendererUrl('file:///C:/other/index.html', expected)).toBe(false)
    expect(isTrustedRendererUrl('http://localhost:5173.evil.invalid/', 'http://localhost:5173/')).toBe(false)
  })
})

describe('ADB stream results', () => {
  it('rejects partial output on timeout', async () => {
    const stream = new PassThrough()
    const result = readStreamToString(stream, 10)
    stream.write('partial')
    await expect(result).rejects.toThrow('timed out')
  })
  it('rejects premature closure', async () => {
    const stream = new PassThrough()
    const result = readStreamToString(stream)
    stream.destroy()
    await expect(result).rejects.toThrow('closed')
  })
  it('returns complete output', async () => {
    const stream = new PassThrough()
    const result = readStreamToString(stream)
    stream.end('complete')
    await expect(result).resolves.toBe('complete')
  })
  it('probes protocol without starting an executable', async () => {
    const server = createServer(socket => socket.once('data', () => socket.end('OKAY00040029')))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No test port')
    try {
      expect(await probeAdbServer(address.port)).toBe('ready')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
    expect(await probeAdbServer(address.port)).toBe('absent')
  })
})

import { OperationCoordinator } from '../electron/main/operations/coordinator'

describe('operation coordinator', () => {
  it('rejects overlapping operations on one device and allows independent devices', async () => {
    const coordinator = new OperationCoordinator()
    let finish!: () => void
    const active = coordinator.run('one', () => new Promise<void>(resolve => { finish = resolve }))
    await expect(coordinator.run('one', async () => 1)).rejects.toThrow('in progress')
    await expect(coordinator.run('two', async () => 2)).resolves.toBe(2)
    finish()
    await active
    await expect(coordinator.run('one', async () => 3)).resolves.toBe(3)
  })
})

describe('persistent operation ledger', () => {
  it('preserves completed records and marks interrupted operations unknown on reopening', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { initDatabase, closeDatabase } = await import('../electron/main/db')
    const { packageOperations, listOperations } = await import('../electron/main/operations/coordinator')
    const directory = mkdtempSync(join(tmpdir(), 'nexus-ledger-'))
    try {
      const db = initDatabase(directory)
      await packageOperations.run('fixture', async () => ({ succeeded: 1, failed: 0 }))
      db.prepare("INSERT INTO operation_ledger (id, device_id, kind, started_at, outcome) VALUES ('interrupted','fixture','test','2026-01-01','running')").run()
      closeDatabase()
      initDatabase(directory)
      expect(listOperations()).toEqual(expect.arrayContaining([
        expect.objectContaining({ outcome: 'completed', deviceId: 'fixture' }),
        expect.objectContaining({ id: 'interrupted', outcome: 'unknown' })
      ]))
    } finally {
      closeDatabase()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('APK inspector isolation', () => {
  it('rejects malformed APK input without terminating the calling process', async () => {
    const { inspectApkFile } = await import('../electron/main/adb/packages')
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const directory = mkdtempSync(join(tmpdir(), 'nexus-apk-'))
    try {
      const path = join(directory, 'malformed.apk')
      writeFileSync(path, 'invalid zip')
      await expect(inspectApkFile(path)).rejects.toThrow()
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })
})

import { DeviceRegistry } from '../electron/main/adb/registry'
describe('device registry connection generations', () => {
  it('invalidates old scopes after disconnect or authorization changes', () => {
    const registry = new DeviceRegistry()
    registry.set('same-endpoint', { id: 'same-endpoint', type: 'device' })
    const generation = registry.get('same-endpoint')!.generation
    const current = registry.capture('same-endpoint', generation)
    registry.set('same-endpoint', { id: 'same-endpoint', type: 'device' })
    expect(current).not.toThrow()
    registry.delete('same-endpoint')
    registry.set('same-endpoint', { id: 'same-endpoint', type: 'device' })
    expect(current).toThrow('changed')
    expect(() => registry.capture('same-endpoint', generation)).toThrow('changed')
  })
})

import { SessionManager } from '../electron/main/sessions/manager'

describe('device session lifecycle', () => {
  it('stops disconnected sessions and leaves independent sessions active', () => {
    const registry = new DeviceRegistry()
    const manager = new SessionManager()
    const stopped: string[] = []
    for (const id of ['one', 'two']) {
      registry.set(id, { id, type: 'device' })
      manager.register(id, { deviceId: id, assertConnection: registry.capture(id), stop: () => stopped.push(id) })
    }
    registry.delete('one')
    manager.reconcile()
    manager.reconcile()
    expect(stopped).toEqual(['one'])
    manager.stopAll()
    expect(stopped).toEqual(['one', 'two'])
  })
})
