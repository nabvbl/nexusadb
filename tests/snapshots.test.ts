import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDatabase, initDatabase } from '../electron/main/db'
import { computeSnapshotDiff, snapshotsRepo } from '../electron/main/db/repositories'

describe('snapshots repository and diff engine', () => {
  beforeAll(() => {
    initDatabase(':memory:')
  })

  afterAll(() => {
    closeDatabase()
  })

  it('persists snapshots and computes accurate package diffs', () => {
    const snap = snapshotsRepo.create('<device-serial>', 'Baseline', {
      'com.example.one': 'enabled',
      'com.example.two': 'enabled',
      'com.example.three': 'disabled'
    })

    const listed = snapshotsRepo.listByDevice('<device-serial>')
    expect(listed.some((s) => s.id === snap.id && s.packageCount === 3)).toBe(true)

    const diff = computeSnapshotDiff(snap.packages, {
      'com.example.one': 'enabled',
      'com.example.two': 'disabled',
      'com.example.three': 'uninstalled',
      'com.example.four': 'enabled'
    })

    expect(diff.find((d) => d.packageId === 'com.example.one')?.changeType).toBe('unchanged')
    expect(diff.find((d) => d.packageId === 'com.example.two')).toMatchObject({
      savedState: 'enabled',
      currentState: 'disabled',
      changeType: 'changed'
    })
    expect(diff.find((d) => d.packageId === 'com.example.four')?.changeType).toBe('added')
  })
})
