import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import { IUsageProvider } from '../core/IUsageProvider.js'

/**
 * CodexProvider — reads ~/.codex/sessions/*.jsonl
 * Stub: isInstalled() returns false until Codex CLI is present.
 * Implement _parseJsonl() when ready to activate.
 */
export class CodexProvider extends IUsageProvider {
  constructor(opts = {}) {
    super()
    this._basePath = opts.basePath ?? path.join(os.homedir(), '.codex')
  }

  get name() { return 'Codex CLI' }

  async isInstalled() {
    try {
      await fs.access(this._basePath)
      return true
    } catch {
      return false
    }
  }

  getResetTime() {
    // Codex uses a different window — update when known
    const now = new Date()
    return new Date(now.getTime() + 60 * 60 * 1000)
  }

  async scan() {
    const installed = await this.isInstalled()
    return {
      providerName: this.name,
      isInstalled: installed,
      sessions: [],
      totalTokensToday: 0,
      totalTokensThisWindow: 0,
      limitTokens: 0,
      resetTime: installed ? this.getResetTime() : null,
      error: null,
    }
  }
}
