import { test, describe, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import { UsageApiClient } from '../../src/core/UsageApiClient.js'

const MOCK_USAGE = {
  five_hour: { utilization: 39.0, resets_at: '2026-05-29T15:00:00.000Z' },
  seven_day: { utilization: 10.0, resets_at: '2026-06-05T00:00:00.000Z' },
}

const okFetch = async () => ({ ok: true, json: async () => MOCK_USAGE })

describe('UsageApiClient', () => {
  let tmpDir, credPath

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'usage-api-test-'))
    credPath = path.join(tmpDir, '.credentials.json')
    await fs.writeFile(credPath, JSON.stringify({
      claudeAiOauth: { accessToken: 'test-token-123' },
    }))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  test('returns null when credentials file is missing', async () => {
    const client = new UsageApiClient({ credentialsPath: '/nonexistent/.credentials.json', fetch: okFetch })
    assert.equal(await client.fetchUsage(), null)
  })

  test('calls API with correct Authorization and beta headers', async () => {
    let captured
    const client = new UsageApiClient({
      credentialsPath: credPath,
      fetch: async (url, opts) => { captured = opts.headers; return { ok: true, json: async () => MOCK_USAGE } },
    })
    await client.fetchUsage()
    assert.equal(captured['Authorization'], 'Bearer test-token-123')
    assert.equal(captured['anthropic-beta'], 'oauth-2025-04-20')
  })

  test('returns utilization data on success', async () => {
    const client = new UsageApiClient({ credentialsPath: credPath, fetch: okFetch })
    const result = await client.fetchUsage()
    assert.equal(result.five_hour.utilization, 39.0)
    assert.equal(result.seven_day.utilization, 10.0)
  })

  test('returns null on non-ok API response', async () => {
    const client = new UsageApiClient({ credentialsPath: credPath, fetch: async () => ({ ok: false }) })
    assert.equal(await client.fetchUsage(), null)
  })

  test('returns null when fetch throws', async () => {
    const client = new UsageApiClient({
      credentialsPath: credPath,
      fetch: async () => { throw new Error('network error') },
    })
    assert.equal(await client.fetchUsage(), null)
  })

  test('caches result and avoids duplicate fetch calls within TTL', async () => {
    let calls = 0
    const client = new UsageApiClient({
      credentialsPath: credPath,
      fetch: async () => { calls++; return { ok: true, json: async () => MOCK_USAGE } },
    })
    await client.fetchUsage()
    await client.fetchUsage()
    assert.equal(calls, 1)
  })

  test('re-fetches after cache expires', async () => {
    let calls = 0
    const client = new UsageApiClient({
      credentialsPath: credPath,
      fetch: async () => { calls++; return { ok: true, json: async () => MOCK_USAGE } },
    })
    await client.fetchUsage()
    client._cacheExpiry = Date.now() - 1
    await client.fetchUsage()
    assert.equal(calls, 2)
  })
})
