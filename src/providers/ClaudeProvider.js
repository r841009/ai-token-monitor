import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import { IUsageProvider } from '../core/IUsageProvider.js'
import { UsageApiClient } from '../core/UsageApiClient.js'

const WINDOW_LIMIT = 80_000

export class ClaudeProvider extends IUsageProvider {
  /**
   * @param {object}          [opts]
   * @param {string}          [opts.basePath]   override ~/.claude for testing
   * @param {UsageApiClient}  [opts.apiClient]  override for testing
   */
  constructor(opts = {}) {
    super()
    this._basePath  = opts.basePath ?? path.join(os.homedir(), '.claude')
    this._apiClient = opts.apiClient ?? new UsageApiClient({
      credentialsPath: path.join(this._basePath, '.credentials.json'),
    })
    this._lastKnownEstimatedLimit = null
  }

  get name() { return 'Claude Code' }

  async isInstalled() {
    try {
      await fs.access(this._basePath)
      return true
    } catch {
      return false
    }
  }

  /** @returns {Date} fallback when no sessions are in the current window */
  getResetTime() {
    return new Date(Date.now() + 5 * 60 * 60 * 1000)
  }

  async scan() {
    const installed = await this.isInstalled()
    if (!installed) {
      return {
        providerName: this.name,
        isInstalled: false,
        sessions: [],
        totalTokensToday: 0,
        totalTokensThisWindow: 0,
        limitTokens: WINDOW_LIMIT,
        estimatedWindowLimit: null,
        resetTime: null,
        fiveHourUtilization: null,
        fiveHourResetsAt:    null,
        sevenDayUtilization: null,
        sevenDayResetsAt:    null,
        error: null,
      }
    }

    try {
      const [sessions, apiUsage] = await Promise.all([
        this._readAllSessions(),
        this._apiClient.fetchUsage(),
      ])

      const now = new Date()
      const todayStart  = new Date(now.getFullYear(), now.getMonth(), now.getDate())
      const windowStart = new Date(now.getTime() - 5 * 60 * 60 * 1000)

      const todaySessions  = sessions.filter(s => s.timestamp >= todayStart)
      const windowSessions = sessions.filter(s => s.timestamp >= windowStart)

      // Rolling window resets when the oldest session in the window ages out
      const resetTime = windowSessions.length > 0
        ? new Date(Math.min(...windowSessions.map(s => s.timestamp.getTime())) + 5 * 60 * 60 * 1000)
        : null

      const fiveHour = apiUsage?.five_hour ?? null
      const sevenDay = apiUsage?.seven_day ?? null

      // Cache estimated window limit whenever we have valid non-zero utilization
      const utilization = fiveHour?.utilization ?? 0
      const tokWindow   = windowSessions.reduce((s, r) => s + r.totalTokens, 0)
      if (utilization > 0 && tokWindow > 0) {
        this._lastKnownEstimatedLimit = Math.round(tokWindow / (utilization / 100))
      }

      return {
        providerName: this.name,
        isInstalled: true,
        sessions: todaySessions,
        totalTokensToday:      todaySessions.reduce((s, r) => s + r.totalTokens, 0),
        totalTokensThisWindow: windowSessions.reduce((s, r) => s + r.totalTokens, 0),
        limitTokens: WINDOW_LIMIT,
        estimatedWindowLimit: this._lastKnownEstimatedLimit,
        resetTime,
        fiveHourUtilization: fiveHour?.utilization ?? null,
        fiveHourResetsAt:    fiveHour?.resets_at ? new Date(fiveHour.resets_at) : null,
        sevenDayUtilization: sevenDay?.utilization ?? null,
        sevenDayResetsAt:    sevenDay?.resets_at ? new Date(sevenDay.resets_at) : null,
        error: null,
      }
    } catch (err) {
      return {
        providerName: this.name,
        isInstalled: true,
        sessions: [],
        totalTokensToday: 0,
        totalTokensThisWindow: 0,
        limitTokens: WINDOW_LIMIT,
        estimatedWindowLimit: this._lastKnownEstimatedLimit,
        resetTime: null,
        fiveHourUtilization: null,
        fiveHourResetsAt:    null,
        sevenDayUtilization: null,
        sevenDayResetsAt:    null,
        error: err.message,
      }
    }
  }

  // ─── private ────────────────────────────────────────────────────

  async _readAllSessions() {
    const projectsDir = path.join(this._basePath, 'projects')
    let projectDirs

    try {
      projectDirs = await fs.readdir(projectsDir)
    } catch {
      return []
    }

    const perProject = await Promise.all(
      projectDirs.map(async proj => {
        const projDir = path.join(projectsDir, proj)
        let files
        try {
          files = await fs.readdir(projDir)
        } catch {
          return []
        }
        const perFile = await Promise.all(
          files
            .filter(f => f.endsWith('.jsonl'))
            .map(f => this._parseJsonl(path.join(projDir, f), proj))
        )
        return perFile.flat()
      })
    )

    return perProject.flat()
  }

  async _parseJsonl(filePath, projectPath) {
    let content
    try {
      content = await fs.readFile(filePath, 'utf-8')
    } catch {
      return []
    }

    const lines = content.split('\n').filter(Boolean)
    const sessionId = path.basename(filePath, '.jsonl')

    let title      = null
    let lastPrompt = null
    const records  = []

    for (const line of lines) {
      let entry
      try { entry = JSON.parse(line) } catch { continue }

      if (entry.type === 'ai-title' && entry.aiTitle) {
        title = entry.aiTitle
      }

      if (entry.type === 'last-prompt' && entry.lastPrompt) {
        lastPrompt = String(entry.lastPrompt).slice(0, 500)
      }

      // Claude Code JSONL: assistant messages with usage + stop_reason
      if (
        entry.type === 'assistant' &&
        entry.message?.stop_reason &&
        entry.message?.usage
      ) {
        const usage = entry.message.usage
        // Only count input_tokens + output_tokens ("net new" tokens per turn).
        // cache_creation_input_tokens is excluded because it includes the previous
        // turn's output being re-cached, causing each output to be counted twice.
        // cache_read_input_tokens is excluded because it re-reads already-counted context.
        const inputTokens  = usage.input_tokens  ?? 0
        const outputTokens = usage.output_tokens ?? 0

        records.push({
          sessionId,
          inputTokens,
          outputTokens,
          totalTokens: inputTokens + outputTokens,
          timestamp: entry.timestamp ? new Date(entry.timestamp) : new Date(),
          projectPath,
        })
      }
    }

    // Attach session-level metadata to every turn record
    return records.map(r => ({ ...r, title, lastPrompt }))
  }
}
