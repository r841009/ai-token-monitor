import fs from 'fs/promises'
import path from 'path'
import os from 'os'
import { IUsageProvider } from '../core/IUsageProvider.js'

/**
 * GeminiProvider — reads ~/.gemini/ telemetry
 * Stub: implement _parseSessionLogs() when Gemini CLI is installed.
 */
export class GeminiProvider extends IUsageProvider {
  constructor(opts = {}) {
    super()
    this._basePath = opts.basePath ?? path.join(os.homedir(), '.gemini')
  }

  get name() { return 'Gemini CLI' }

  async isInstalled() {
    try {
      await fs.access(this._basePath)
      return true
    } catch {
      return false
    }
  }

  getResetTime() {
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
