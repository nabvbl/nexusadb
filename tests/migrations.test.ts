import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initDatabase, closeDatabase } from '../electron/main/db'
import { snapshotsRepo } from '../electron/main/db/repositories'

describe('SQLite v1 snapshot migration', () => {
  it('retains prior snapshots and records new verified fingerprints', () => {
    const directory = mkdtempSync(join(tmpdir(), 'nexus-db-v1-'))
    try {
      const db = initDatabase(directory)
      db.exec('ALTER TABLE snapshots DROP COLUMN device_fingerprint; PRAGMA user_version = 1;')
      db.prepare('INSERT INTO snapshots(id, device_id, name, created_at, packages_state_json) VALUES (?, ?, ?, ?, ?)')
        .run('legacy', 'fixture', 'Previous snapshot', '2026-01-01', '{"com.example.app":"enabled"}')
      closeDatabase()
      const migrated = initDatabase(directory)
      expect(migrated.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: 2 })
      expect(snapshotsRepo.getById('legacy')).toMatchObject({ deviceFingerprint: null, packages: { 'com.example.app': 'enabled' } })
      const verified = snapshotsRepo.create('fixture', 'Verified', { 'com.example.app': 'disabled' }, 'fixture-fingerprint')
      expect(snapshotsRepo.getById(verified.id)).toMatchObject({ deviceFingerprint: 'fixture-fingerprint' })
    } finally {
      closeDatabase()
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
