import { test, describe, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import { ClaudeProvider } from '../../src/providers/ClaudeProvider.js'

async function makeFakeClaudeDir(baseDir, sessions) {
  for (const s of sessions) {
    const dir = path.join(baseDir, 'projects', s.project)
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, `${s.sessionId}.jsonl`), s.lines.join('\n'))
  }
}

function assistantLine(inputTokens, outputTokens, isoTimestamp) {
  return JSON.stringify({
    type: 'assistant', timestamp: isoTimestamp,
    message: { stop_reason: 'end_turn', usage: { input_tokens: inputTokens, output_tokens: outputTokens } },
  })
}

describe('ClaudeProvider', () => {
  let tmpDir, provider

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-test-'))
    provider = new ClaudeProvider({ basePath: tmpDir })
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  test('name is "Claude Code"', () => {
    assert.equal(provider.name, 'Claude Code')
  })

  test('isInstalled true when path exists', async () => {
    assert.equal(await provider.isInstalled(), true)
  })

  test('isInstalled false when path missing', async () => {
    const p = new ClaudeProvider({ basePath: '/nonexistent/xyz' })
    assert.equal(await p.isInstalled(), false)
  })

  test('scan returns isInstalled false when path missing', async () => {
    const p = new ClaudeProvider({ basePath: '/nonexistent/xyz' })
    const r = await p.scan()
    assert.equal(r.isInstalled, false)
    assert.deepEqual(r.sessions, [])
    assert.equal(r.error, null)
  })

  test('scan returns empty when no projects', async () => {
    const r = await provider.scan()
    assert.equal(r.isInstalled, true)
    assert.deepEqual(r.sessions, [])
    assert.equal(r.totalTokensToday, 0)
  })

  test('scan parses tokens correctly', async () => {
    const now = new Date().toISOString()
    await makeFakeClaudeDir(tmpDir, [{
      project: 'proj', sessionId: 'sess-1',
      lines: [assistantLine(1000, 500, now), assistantLine(2000, 800, now)],
    }])
    const r = await provider.scan()
    assert.equal(r.sessions.length, 2)
    assert.equal(r.totalTokensToday, 4300)
  })

  test('scan ignores lines without stop_reason', async () => {
    const now = new Date().toISOString()
    await makeFakeClaudeDir(tmpDir, [{
      project: 'proj', sessionId: 'sess-1',
      lines: [
        JSON.stringify({ type: 'assistant', timestamp: now, message: { usage: { input_tokens: 999, output_tokens: 999 } } }),
        assistantLine(100, 50, now),
      ],
    }])
    const r = await provider.scan()
    assert.equal(r.totalTokensToday, 150)
  })

  test('scan ignores malformed JSON', async () => {
    const now = new Date().toISOString()
    await makeFakeClaudeDir(tmpDir, [{
      project: 'proj', sessionId: 'sess-1',
      lines: ['NOT VALID JSON {{{', assistantLine(200, 100, now)],
    }])
    const r = await provider.scan()
    assert.equal(r.totalTokensToday, 300)
  })

  test('scan reads multiple projects', async () => {
    const now = new Date().toISOString()
    await makeFakeClaudeDir(tmpDir, [
      { project: 'proj-a', sessionId: 'sess-1', lines: [assistantLine(1000, 200, now)] },
      { project: 'proj-b', sessionId: 'sess-2', lines: [assistantLine(500, 100, now)] },
    ])
    const r = await provider.scan()
    assert.equal(r.totalTokensToday, 1800)
  })

  test('totalTokensThisWindow only counts last 5 hours', async () => {
    const now = new Date()
    const sixHAgo = new Date(now - 6 * 3600_000).toISOString()
    const oneHAgo = new Date(now - 1 * 3600_000).toISOString()
    await makeFakeClaudeDir(tmpDir, [{
      project: 'proj', sessionId: 'sess',
      lines: [assistantLine(5000, 1000, sixHAgo), assistantLine(1000, 200, oneHAgo)],
    }])
    const r = await provider.scan()
    assert.equal(r.totalTokensThisWindow, 1200)
    assert.equal(r.totalTokensToday, 7200)
  })

  test('getResetTime returns a future Date', () => {
    const reset = provider.getResetTime()
    assert.ok(reset instanceof Date)
    assert.ok(reset.getTime() > Date.now())
  })

  test('scan result has no error on success', async () => {
    const r = await provider.scan()
    assert.equal(r.error, null)
  })

  test('resetTime equals oldest window session + 5h', async () => {
    const now = new Date()
    const twoHAgo = new Date(now - 2 * 3600_000).toISOString()
    const oneHAgo = new Date(now - 1 * 3600_000).toISOString()
    await makeFakeClaudeDir(tmpDir, [{
      project: 'proj', sessionId: 'sess',
      lines: [assistantLine(100, 50, twoHAgo), assistantLine(100, 50, oneHAgo)],
    }])
    const r = await provider.scan()
    const expected = new Date(new Date(twoHAgo).getTime() + 5 * 60 * 60 * 1000)
    assert.ok(r.resetTime instanceof Date)
    assert.ok(Math.abs(r.resetTime.getTime() - expected.getTime()) < 1000)
  })

  test('resetTime is null when window is empty', async () => {
    const now = new Date()
    const sixHAgo = new Date(now - 6 * 3600_000).toISOString()
    await makeFakeClaudeDir(tmpDir, [{
      project: 'proj', sessionId: 'sess',
      lines: [assistantLine(1000, 500, sixHAgo)],
    }])
    const r = await provider.scan()
    assert.equal(r.resetTime, null)
  })

  test('scan result includes limitTokens', async () => {
    const r = await provider.scan()
    assert.ok(typeof r.limitTokens === 'number')
    assert.ok(r.limitTokens > 0)
  })

  test('scan includes utilization from API client', async () => {
    const mockApiClient = {
      fetchUsage: async () => ({
        five_hour: { utilization: 45.0, resets_at: '2026-05-29T15:00:00.000Z' },
        seven_day: { utilization: 20.0, resets_at: '2026-06-05T00:00:00.000Z' },
      }),
    }
    const p = new ClaudeProvider({ basePath: tmpDir, apiClient: mockApiClient })
    const r = await p.scan()
    assert.equal(r.fiveHourUtilization, 45.0)
    assert.equal(r.sevenDayUtilization, 20.0)
    assert.ok(r.fiveHourResetsAt instanceof Date)
    assert.ok(r.sevenDayResetsAt instanceof Date)
  })

  test('scan handles API failure gracefully', async () => {
    const mockApiClient = { fetchUsage: async () => null }
    const p = new ClaudeProvider({ basePath: tmpDir, apiClient: mockApiClient })
    const r = await p.scan()
    assert.equal(r.fiveHourUtilization, null)
    assert.equal(r.sevenDayUtilization, null)
    assert.equal(r.error, null)
  })

  test('estimatedWindowLimit is cached and returned after utilization drops to 0', async () => {
    const now = new Date().toISOString()
    await makeFakeClaudeDir(tmpDir, [{
      project: 'proj', sessionId: 'sess',
      lines: [assistantLine(1000, 200, now)],
    }])
    // First scan: utilization = 40 → estimate = 1200 / 0.4 = 3000
    const mockApiClient = { fetchUsage: async () => ({
      five_hour: { utilization: 40, resets_at: new Date(Date.now() + 3600000).toISOString() },
      seven_day: { utilization: 5,  resets_at: new Date(Date.now() + 86400000 * 6).toISOString() },
    }) }
    const p = new ClaudeProvider({ basePath: tmpDir, apiClient: mockApiClient })
    const r1 = await p.scan()
    assert.ok(r1.estimatedWindowLimit > 0, 'should compute estimate when utilization > 0')

    // Second scan: utilization drops to 0 (reset) — cached value must survive
    mockApiClient.fetchUsage = async () => ({
      five_hour: { utilization: 0, resets_at: new Date(Date.now() + 18000000).toISOString() },
      seven_day: { utilization: 5, resets_at: new Date(Date.now() + 86400000 * 6).toISOString() },
    })
    const r2 = await p.scan()
    assert.equal(r2.estimatedWindowLimit, r1.estimatedWindowLimit, 'cached limit must persist after reset')
  })

  test('scan excludes cache_read_input_tokens from token count', async () => {
    const now = new Date().toISOString()
    const lineWithCache = JSON.stringify({
      type: 'assistant', timestamp: now,
      message: {
        stop_reason: 'end_turn',
        usage: {
          input_tokens: 10,
          cache_creation_input_tokens: 50,
          cache_read_input_tokens: 5000,
          output_tokens: 100,
        },
      },
    })
    await makeFakeClaudeDir(tmpDir, [{
      project: 'proj', sessionId: 'sess',
      lines: [lineWithCache],
    }])
    const r = await provider.scan()
    // 10 + 50 + 100 = 160, cache_read (5000) must NOT be included
    assert.equal(r.totalTokensToday, 160)
  })
})
