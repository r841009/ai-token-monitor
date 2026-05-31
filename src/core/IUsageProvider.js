/**
 * @typedef {Object} SessionRecord
 * @property {string}      sessionId
 * @property {number}      inputTokens
 * @property {number}      outputTokens
 * @property {number}      totalTokens
 * @property {Date}        timestamp
 * @property {string}      projectPath
 * @property {string|null} title
 * @property {string|null} lastPrompt
 */

/**
 * @typedef {Object} UsageData
 * @property {string}          providerName
 * @property {boolean}         isInstalled
 * @property {SessionRecord[]} sessions
 * @property {number}          totalTokensToday
 * @property {number}          totalTokensThisWindow
 * @property {number}          limitTokens
 * @property {number|null}     estimatedWindowLimit
 * @property {Date|null}       resetTime
 * @property {number|null}     fiveHourUtilization
 * @property {Date|null}       fiveHourResetsAt
 * @property {number|null}     sevenDayUtilization
 * @property {Date|null}       sevenDayResetsAt
 * @property {string|null}     error
 */

/**
 * All AI providers must implement this interface.
 *
 * @interface IUsageProvider
 */
export class IUsageProvider {
  /** @type {string} */
  get name() { throw new Error('name not implemented') }

  /** @returns {Promise<boolean>} */
  async isInstalled() { throw new Error('isInstalled() not implemented') }

  /** @returns {Promise<UsageData>} */
  async scan() { throw new Error('scan() not implemented') }

  /** @returns {Date} */
  getResetTime() { throw new Error('getResetTime() not implemented') }
}
