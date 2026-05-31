import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { SyncService } from '../../src/services/SyncService.js'

const makeRecord = (overrides = {}) => ({
  sessionId:    'sess-1',
  projectPath:  'my-project',
  title:        'Test Session',
  lastPrompt:   'Hello world',
  inputTokens:  100,
  outputTokens: 50,
  totalTokens:  150,
  timestamp:    new Date('2026-05-30T10:00:00Z'),
  ...overrides,
})

const makeScanResult = (sessions = [makeRecord()]) => ({
  providerName: 'Claude Code',
  isInstalled:  true,
  sessions,
  totalTokensToday:      150,
  totalTokensThisWindow: 150,
})

describe('SyncService', () => {
  let upsertedSessions, insertedTurns, upsertedDaily, mockRepo, svc

  beforeEach(() => {
    upsertedSessions = []
    insertedTurns    = []
    upsertedDaily    = []
    mockRepo = {
      upsertSession:   async s => upsertedSessions.push(s),
      insertTurn:      async t => insertedTurns.push(t),
      upsertDailyUsage: async d => upsertedDaily.push(d),
    }
    svc = new SyncService(mockRepo)
  })

  test('upserts one session per unique sessionId', async () => {
    await svc.sync([makeScanResult([
      makeRecord({ sessionId: 's1' }),
      makeRecord({ sessionId: 's1' }),  // same session, two turns
      makeRecord({ sessionId: 's2' }),
    ])])
    assert.equal(upsertedSessions.length, 2)
  })

  test('inserts one turn per record', async () => {
    await svc.sync([makeScanResult([
      makeRecord({ sessionId: 's1', timestamp: new Date('2026-05-30T10:00:00Z') }),
      makeRecord({ sessionId: 's1', timestamp: new Date('2026-05-30T10:01:00Z') }),
    ])])
    assert.equal(insertedTurns.length, 2)
  })

  test('upserts daily usage per provider', async () => {
    await svc.sync([makeScanResult()])
    assert.equal(upsertedDaily.length, 1)
    assert.equal(upsertedDaily[0].provider, 'Claude Code')
  })

  test('aggregates total tokens correctly in daily usage', async () => {
    await svc.sync([makeScanResult([
      makeRecord({ totalTokens: 100, inputTokens: 80, outputTokens: 20 }),
      makeRecord({ totalTokens: 200, inputTokens: 160, outputTokens: 40, sessionId: 's2', timestamp: new Date('2026-05-30T11:00:00Z') }),
    ])])
    assert.equal(upsertedDaily[0].totalTokens, 300)
    assert.equal(upsertedDaily[0].sessionCount, 2)
  })

  test('sets firstSeenAt and lastSeenAt from turn timestamps', async () => {
    const early = new Date('2026-05-30T09:00:00Z')
    const late  = new Date('2026-05-30T11:00:00Z')
    await svc.sync([makeScanResult([
      makeRecord({ sessionId: 's1', timestamp: late }),
      makeRecord({ sessionId: 's1', timestamp: early }),
    ])])
    const session = upsertedSessions.find(s => s.sessionId === 's1')
    assert.deepEqual(session.firstSeenAt, early)
    assert.deepEqual(session.lastSeenAt,  late)
  })

  test('skips providers that are not installed', async () => {
    await svc.sync([{ providerName: 'Codex CLI', isInstalled: false, sessions: [] }])
    assert.equal(upsertedSessions.length, 0)
    assert.equal(upsertedDaily.length, 0)
  })

  test('skips providers with empty sessions', async () => {
    await svc.sync([{ providerName: 'Claude Code', isInstalled: true, sessions: [] }])
    assert.equal(upsertedSessions.length, 0)
  })

  test('does not throw if repo throws (isolates errors)', async () => {
    mockRepo.upsertSession = async () => { throw new Error('db down') }
    await assert.doesNotReject(() => svc.sync([makeScanResult()]))
  })
})
