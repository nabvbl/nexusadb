import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDatabase, initDatabase } from '../electron/main/db'
import { catalogRepo } from '../electron/main/db/repositories'
import { parseUadListJson } from '../electron/main/sync/uadList'

describe('UAD-ng list parser and case-insensitive catalog lookup', () => {
  beforeAll(() => {
    initDatabase(':memory:')
  })

  afterAll(() => {
    closeDatabase()
  })

  it('parses valid UAD-ng entries with nullable arrays and unknown fields', () => {
    const sample = {
      'com.example.Bloat': {
        list: 'Oem',
        description: 'Sample OEM bloatware',
        dependencies: null,
        neededBy: ['com.example.Launcher'],
        labels: null,
        removal: 'Recommended',
        extraUnknownField: 123
      }
    }

    const parsed = parseUadListJson(sample)
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toEqual({
      packageId: 'com.example.Bloat',
      listCategory: 'Oem',
      description: 'Sample OEM bloatware',
      dependencies: [],
      neededBy: ['com.example.Launcher'],
      removalTier: 'Recommended'
    })

    catalogRepo.replaceAll(parsed)
    const map = catalogRepo.getAllMap()
    const match = map.get('com.example.bloat')
    expect(match?.packageId).toBe('com.example.Bloat')
    expect(match?.removalTier).toBe('Recommended')
  })
})
