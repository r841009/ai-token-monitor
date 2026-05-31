export class SyncService {
  /** @param {import('../repositories/SessionRepository.js').SessionRepository} repo */
  constructor(repo) {
    this._repo = repo
  }

  /**
   * Sync scan results into the database.
   * Errors are caught per-provider to avoid breaking the API response.
   * @param {import('../core/IUsageProvider.js').UsageData[]} scanResults
   */
  async sync(scanResults) {
    for (const result of scanResults) {
      if (!result.isInstalled || !result.sessions?.length) continue
      try {
        await this._syncProvider(result)
      } catch {
        // DB errors must not surface to the caller
      }
    }
  }

  async _syncProvider(result) {
    const { providerName, sessions } = result

    // Aggregate turns by sessionId
    const sessionMap = new Map()
    for (const record of sessions) {
      if (!sessionMap.has(record.sessionId)) {
        sessionMap.set(record.sessionId, {
          sessionId:    record.sessionId,
          provider:     providerName,
          projectPath:  record.projectPath ?? null,
          title:        record.title       ?? null,
          lastPrompt:   record.lastPrompt  ?? null,
          firstSeenAt:  record.timestamp,
          lastSeenAt:   record.timestamp,
          totalTokens:  0,
          inputTokens:  0,
          outputTokens: 0,
        })
      }
      const s = sessionMap.get(record.sessionId)
      s.totalTokens  += record.totalTokens
      s.inputTokens  += record.inputTokens
      s.outputTokens += record.outputTokens
      if (record.timestamp < s.firstSeenAt) s.firstSeenAt = record.timestamp
      if (record.timestamp > s.lastSeenAt)  s.lastSeenAt  = record.timestamp
      if (record.title)      s.title      = record.title
      if (record.lastPrompt) s.lastPrompt = record.lastPrompt
    }

    // Upsert sessions + turns
    for (const session of sessionMap.values()) {
      await this._repo.upsertSession(session)
    }
    for (const record of sessions) {
      await this._repo.insertTurn(record)
    }

    // Upsert today's daily_usage snapshot
    const today = new Date().toISOString().slice(0, 10)
    const totals = sessions.reduce(
      (acc, r) => {
        acc.totalTokens  += r.totalTokens
        acc.inputTokens  += r.inputTokens
        acc.outputTokens += r.outputTokens
        return acc
      },
      { totalTokens: 0, inputTokens: 0, outputTokens: 0 }
    )
    await this._repo.upsertDailyUsage({
      date:         today,
      provider:     providerName,
      totalTokens:  totals.totalTokens,
      inputTokens:  totals.inputTokens,
      outputTokens: totals.outputTokens,
      sessionCount: sessionMap.size,
    })
  }
}
