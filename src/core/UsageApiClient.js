import fs from 'fs/promises'
import path from 'path'
import os from 'os'

const CACHE_TTL = 5 * 60 * 1000
const API_URL   = 'https://api.anthropic.com/api/oauth/usage'

export class UsageApiClient {
  /**
   * @param {object}   [opts]
   * @param {string}   [opts.credentialsPath]  override ~/.claude/.credentials.json for testing
   * @param {Function} [opts.fetch]            override globalThis.fetch for testing
   */
  constructor(opts = {}) {
    this._credentialsPath = opts.credentialsPath ?? path.join(os.homedir(), '.claude', '.credentials.json')
    this._fetch      = opts.fetch ?? globalThis.fetch
    this._cache      = null
    this._cacheExpiry = 0
  }

  /**
   * Returns usage data from Anthropic OAuth API, with 5-minute in-memory cache.
   * Returns null on any failure (missing credentials, network error, non-ok response).
   * @returns {Promise<{five_hour:{utilization:number,resets_at:string}, seven_day:{utilization:number,resets_at:string}}|null>}
   */
  async fetchUsage() {
    if (this._cache && Date.now() < this._cacheExpiry) {
      return this._cache
    }

    const token = await this._readToken()
    if (!token) return null

    try {
      const res = await this._fetch(API_URL, {
        headers: {
          'Authorization':    `Bearer ${token}`,
          'anthropic-beta':   'oauth-2025-04-20',
          'User-Agent':       'claude-code/2.1.76',
        },
      })
      if (!res.ok) return null

      const data = await res.json()
      this._cache      = data
      this._cacheExpiry = Date.now() + CACHE_TTL
      return data
    } catch {
      return null
    }
  }

  async _readToken() {
    try {
      const raw = await fs.readFile(this._credentialsPath, 'utf-8')
      return JSON.parse(raw)?.claudeAiOauth?.accessToken ?? null
    } catch {
      return null
    }
  }
}
