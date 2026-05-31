export class SessionRepository {
  /** @param {import('../core/Database.js').Database} db */
  constructor(db) {
    this._db = db
  }

  // ─── Write ──────────────────────────────────────────────────────────────

  async upsertSession({ sessionId, provider, projectPath, title, lastPrompt, firstSeenAt, lastSeenAt }) {
    await this._db.query(`
      INSERT INTO sessions (session_id, provider, project_path, title, last_prompt, first_seen_at, last_seen_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (session_id) DO UPDATE SET
        title        = COALESCE(EXCLUDED.title,       sessions.title),
        last_prompt  = COALESCE(EXCLUDED.last_prompt, sessions.last_prompt),
        last_seen_at = GREATEST(sessions.last_seen_at, EXCLUDED.last_seen_at)
    `, [sessionId, provider, projectPath, title, lastPrompt, firstSeenAt, lastSeenAt])
  }

  async insertTurn({ sessionId, timestamp, inputTokens, outputTokens, totalTokens }) {
    const date = new Date(timestamp).toISOString().slice(0, 10)
    await this._db.query(`
      INSERT INTO session_turns (session_id, timestamp, date, input_tokens, output_tokens, total_tokens)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (session_id, timestamp) DO NOTHING
    `, [sessionId, timestamp, date, inputTokens, outputTokens, totalTokens])
  }

  async upsertDailyUsage({ date, provider, totalTokens, inputTokens, outputTokens, sessionCount }) {
    await this._db.query(`
      INSERT INTO daily_usage (date, provider, total_tokens, input_tokens, output_tokens, session_count)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (date, provider) DO UPDATE SET
        total_tokens  = EXCLUDED.total_tokens,
        input_tokens  = EXCLUDED.input_tokens,
        output_tokens = EXCLUDED.output_tokens,
        session_count = EXCLUDED.session_count
    `, [date, provider, totalTokens, inputTokens, outputTokens, sessionCount])
  }

  // ─── Read ────────────────────────────────────────────────────────────────

  /**
   * Top N sessions by tokens for the given period.
   * @param {'day'|'week'|'month'} period
   * @param {number} [limit]
   */
  async getTopSessions(period = 'day', limit = 10) {
    const days = { day: '0', week: '6', month: '29', year: '364' }[period] ?? '29'
    const interval = days + ' days'
    const { rows } = await this._db.query(`
      SELECT
        s.session_id,
        COALESCE(s.title, '(無標題)') AS title,
        LEFT(COALESCE(s.last_prompt, ''), 200)  AS last_prompt,
        s.project_path,
        SUM(t.total_tokens)  AS total_tokens,
        MIN(t.timestamp)     AS first_turn,
        MAX(t.timestamp)     AS last_turn
      FROM session_turns t
      JOIN sessions s ON s.session_id = t.session_id
      WHERE t.date >= CURRENT_DATE - ($1::text || ' days')::INTERVAL
      GROUP BY s.session_id, s.title, s.last_prompt, s.project_path
      ORDER BY total_tokens DESC
      LIMIT $2
    `, [interval.split(' ')[0], limit])
    return rows
  }

  /** Daily token totals for the last N days (for line chart). */
  async getDailyUsage(days = 30) {
    const { rows } = await this._db.query(`
      SELECT date, SUM(total_tokens) AS total_tokens, SUM(session_count) AS session_count
      FROM daily_usage
      WHERE date >= CURRENT_DATE - ($1 * INTERVAL '1 day')
      GROUP BY date
      ORDER BY date
    `, [days - 1])
    return rows
  }

  /** Weekly token totals for the last N weeks (for bar chart). */
  async getWeeklyUsage(weeks = 12) {
    const { rows } = await this._db.query(`
      SELECT
        DATE_TRUNC('week', date)::DATE AS week_start,
        SUM(total_tokens) AS total_tokens,
        SUM(session_count) AS session_count
      FROM daily_usage
      WHERE date >= CURRENT_DATE - ($1 * INTERVAL '1 week')
      GROUP BY week_start
      ORDER BY week_start
    `, [weeks])
    return rows
  }

  /** Monthly token totals for the last N months (for bar chart). */
  async getMonthlyUsage(months = 12) {
    const { rows } = await this._db.query(`
      SELECT
        DATE_TRUNC('month', date)::DATE AS month_start,
        SUM(total_tokens) AS total_tokens,
        SUM(session_count) AS session_count
      FROM daily_usage
      WHERE date >= CURRENT_DATE - ($1 * INTERVAL '1 month')
      GROUP BY month_start
      ORDER BY month_start
    `, [months])
    return rows
  }
}
