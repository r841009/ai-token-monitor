import pg from 'pg'

const { Pool } = pg

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  session_id    VARCHAR(100) PRIMARY KEY,
  provider      VARCHAR(50)  NOT NULL DEFAULT 'Claude Code',
  project_path  VARCHAR(500),
  title         TEXT,
  last_prompt   TEXT,
  first_seen_at TIMESTAMPTZ  NOT NULL,
  last_seen_at  TIMESTAMPTZ  NOT NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS session_turns (
  id            SERIAL       PRIMARY KEY,
  session_id    VARCHAR(100) NOT NULL REFERENCES sessions(session_id),
  timestamp     TIMESTAMPTZ  NOT NULL,
  date          DATE         NOT NULL,
  input_tokens  BIGINT       NOT NULL DEFAULT 0,
  output_tokens BIGINT       NOT NULL DEFAULT 0,
  total_tokens  BIGINT       NOT NULL DEFAULT 0,
  UNIQUE (session_id, timestamp)
);

CREATE TABLE IF NOT EXISTS daily_usage (
  date          DATE        NOT NULL,
  provider      VARCHAR(50) NOT NULL DEFAULT 'Claude Code',
  total_tokens  BIGINT      NOT NULL DEFAULT 0,
  input_tokens  BIGINT      NOT NULL DEFAULT 0,
  output_tokens BIGINT      NOT NULL DEFAULT 0,
  session_count INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (date, provider)
);

CREATE INDEX IF NOT EXISTS idx_turns_date       ON session_turns(date);
CREATE INDEX IF NOT EXISTS idx_turns_session    ON session_turns(session_id);
CREATE INDEX IF NOT EXISTS idx_sessions_last    ON sessions(last_seen_at);
`

export class Database {
  /**
   * @param {import('pg').PoolConfig} config
   */
  constructor(config) {
    this._pool = new Pool(config)
  }

  /** Create tables if they don't exist. */
  async initialize() {
    await this._pool.query(SCHEMA)
  }

  /**
   * @param {string}  sql
   * @param {any[]}   [params]
   * @returns {Promise<import('pg').QueryResult>}
   */
  async query(sql, params = []) {
    return this._pool.query(sql, params)
  }

  async end() {
    await this._pool.end()
  }
}
