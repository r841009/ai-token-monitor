/**
 * ProviderRegistry
 *
 * Dependency injection container for usage providers.
 * Add a new AI provider with registry.register(new FooProvider()).
 * The rest of the app is unaffected.
 */
export class ProviderRegistry {
  constructor() {
    /** @type {import('./IUsageProvider.js').IUsageProvider[]} */
    this._providers = []
  }

  /**
   * Register a provider.
   * @param {import('./IUsageProvider.js').IUsageProvider} provider
   */
  register(provider) {
    if (this._providers.find(p => p.name === provider.name)) {
      throw new Error(`Provider "${provider.name}" is already registered`)
    }
    this._providers.push(provider)
  }

  /**
   * Unregister by name (useful in tests).
   * @param {string} name
   */
  unregister(name) {
    this._providers = this._providers.filter(p => p.name !== name)
  }

  /** @returns {string[]} */
  get registeredNames() {
    return this._providers.map(p => p.name)
  }

  /**
   * Scan all registered providers in parallel.
   * Never throws — errors are captured inside UsageData.error.
   * @returns {Promise<import('./IUsageProvider.js').UsageData[]>}
   */
  async scanAll() {
    return Promise.all(
      this._providers.map(p =>
        p.scan().catch(err => ({
          providerName: p.name,
          isInstalled: false,
          sessions: [],
          totalTokensToday: 0,
          totalTokensThisWindow: 0,
          limitTokens: 0,
          estimatedWindowLimit: null,
          resetTime: null,
          fiveHourUtilization: null,
          fiveHourResetsAt: null,
          sevenDayUtilization: null,
          sevenDayResetsAt: null,
          error: err.message,
        }))
      )
    )
  }
}
