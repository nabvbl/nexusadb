import { describe, expect, it } from 'vitest'
import {
  hostSchema,
  packageIdSchema,
  portSchema,
  quoteShellArg,
  sanitizeRemotePath,
  tokenizeExtraFlags
} from '../src/shared/validators'

describe('security validators and sanitizers', () => {
  it('validates Android package IDs and rejects shell injection', () => {
    expect(packageIdSchema.parse('com.google.android.youtube')).toBe('com.google.android.youtube')
    expect(packageIdSchema.parse('org.example.app_1-beta')).toBe('org.example.app_1-beta')
    expect(() => packageIdSchema.parse('com.example; rm -rf /')).toThrow()
    expect(() => packageIdSchema.parse('com.example$(id)')).toThrow()
  })

  it('validates TCP/IP hosts and ports', () => {
    expect(hostSchema.parse('192.0.2.10')).toBe('192.0.2.10')
    expect(portSchema.parse('5555')).toBe(5555)
    expect(() => portSchema.parse(70000)).toThrow()
    expect(() => hostSchema.parse('192.0.2.10;ls')).toThrow()
  })

  it('sanitizes remote POSIX paths', () => {
    expect(sanitizeRemotePath('/sdcard//Download/../DCIM')).toBe('/sdcard/DCIM')
    expect(sanitizeRemotePath('/')).toBe('/')
    expect(() => sanitizeRemotePath('relative/path')).toThrow()
    expect(() => sanitizeRemotePath('/sdcard/\0evil')).toThrow()
  })

  it('quotes shell arguments safely', () => {
    expect(quoteShellArg("/sdcard/My File's.txt")).toBe("'/sdcard/My File'\\''s.txt'")
  })

  it('tokenizes scrcpy extra flags without shell metacharacters', () => {
    expect(tokenizeExtraFlags('--no-audio --window-title "Test Device"')).toEqual([
      '--no-audio',
      '--window-title',
      'Test Device'
    ])
    expect(() => tokenizeExtraFlags('--no-audio && calc.exe')).toThrow()
    expect(() => tokenizeExtraFlags('--window-title "unclosed')).toThrow()
  })
})
