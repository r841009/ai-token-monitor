import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { SessionRepository } from '../../src/repositories/SessionRepository.js'

const makeDb = (rows = []) => ({
  calls: [],
  async query(sql, params) {
    this.calls.push({ sql: sql.trim().split('\n')[0], params })
    return { rows }
  },
})

describe('SessionRepository', () => {
  test('upsertSession calls INSERT ... ON CONFLICT', async () => {
    const db = makeDb()
    const repo = new SessionRepository(db)
    await repo.upsertSession({
      sessionId: 's1', provider: 'Claude Code', projectPath: 'proj',
      title: 'Test', lastPrompt: 'Hi',
      firstSeenAt: new Date(), lastSeenAt: new Date(),
    })
    assert.ok(db.calls[0].sql.startsWith('INSERT INTO sessions'))
    assert.equal(db.calls[0].params[0], 's1')
  })

  test('insertTurn derives date from timestamp', async () => {
    const db = makeDb()
    const repo = new SessionRepository(db)
    await repo.insertTurn({
      sessionId: 's1', timestamp: new Date('2026-05-30T10:00:00Z'),
      inputTokens: 10, outputTokens: 5, totalTokens: 15,
    })
    assert.equal(db.calls[0].params[2], '2026-05-30')
  })

  test('upsertDailyUsage calls INSERT ... ON CONFLICT', async () => {
    const db = makeDb()
    const repo = new SessionRepository(db)
    await repo.upsertDailyUsage({
      date: '2026-05-30', provider: 'Claude Code',
      totalTokens: 500, inputTokens: 400, outputTokens: 100, sessionCount: 3,
    })
    assert.ok(db.calls[0].sql.startsWith('INSERT INTO daily_usage'))
  })

  test('getTopSessions queries session_turns with period interval', async () => {
    const db = makeDb([])
    const repo = new SessionRepository(db)
    await repo.getTopSessions('week', 5)
    assert.equal(db.calls[0].params[1], 5)
  })

  test('getDailyUsage queries with correct day offset', async () => {
    const db = makeDb([])
    const repo = new SessionRepository(db)
    await repo.getDailyUsage(30)
    assert.equal(db.calls[0].params[0], 29)
  })
})
