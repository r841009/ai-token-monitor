import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { ProviderRegistry } from '../../src/core/ProviderRegistry.js'

const makeProvider = (name, scanResult = {}) => ({
  name,
  isInstalled: async () => true,
  scan: async () => ({
    providerName: name, isInstalled: true, sessions: [],
    totalTokensToday: 0, totalTokensThisWindow: 0, resetTime: null, error: null,
    ...scanResult,
  }),
  getResetTime: () => new Date(),
})

describe('ProviderRegistry', () => {
  let registry
  beforeEach(() => { registry = new ProviderRegistry() })

  test('starts empty', () => {
    assert.deepEqual(registry.registeredNames, [])
  })

  test('registers a provider', () => {
    registry.register(makeProvider('Claude Code'))
    assert.ok(registry.registeredNames.includes('Claude Code'))
  })

  test('throws on duplicate name', () => {
    registry.register(makeProvider('Claude Code'))
    assert.throws(
      () => registry.register(makeProvider('Claude Code')),
      /already registered/
    )
  })

  test('unregisters a provider', () => {
    registry.register(makeProvider('Claude Code'))
    registry.unregister('Claude Code')
    assert.ok(!registry.registeredNames.includes('Claude Code'))
  })

  test('scanAll returns results from all providers', async () => {
    registry.register(makeProvider('Claude Code', { totalTokensToday: 5000 }))
    registry.register(makeProvider('Codex CLI',   { totalTokensToday: 3000 }))
    const results = await registry.scanAll()
    assert.equal(results.length, 2)
    assert.equal(results[0].totalTokensToday, 5000)
    assert.equal(results[1].totalTokensToday, 3000)
  })

  test('scanAll captures errors without throwing', async () => {
    const broken = { name: 'Broken', scan: async () => { throw new Error('disk error') } }
    registry.register(broken)
    const results = await registry.scanAll()
    assert.equal(results[0].error, 'disk error')
    assert.equal(results[0].isInstalled, false)
  })

  test('scanAll runs in parallel', async () => {
    const delay = ms => new Promise(r => setTimeout(r, ms))
    const slow = name => ({
      name,
      scan: async () => {
        await delay(50)
        return { providerName: name, isInstalled: true, sessions: [], totalTokensToday: 0, totalTokensThisWindow: 0, resetTime: null, error: null }
      },
    })
    registry.register(slow('A'))
    registry.register(slow('B'))
    const start = Date.now()
    await registry.scanAll()
    assert.ok(Date.now() - start < 90, 'should be parallel (~50ms), not sequential (~100ms)')
  })
})
