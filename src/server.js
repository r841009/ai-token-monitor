import http from 'http'
import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'
import { ProviderRegistry } from './core/ProviderRegistry.js'
import { ClaudeProvider } from './providers/ClaudeProvider.js'
import { CodexProvider } from './providers/CodexProvider.js'
import { GeminiProvider } from './providers/GeminiProvider.js'
import { Database } from './core/Database.js'
import { SessionRepository } from './repositories/SessionRepository.js'
import { SyncService } from './services/SyncService.js'
import { DB_CONFIG } from './config.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = path.join(__dirname, '..', 'public')
const PORT = 3000

// ── DB 初始化 ───────────────────────────────────────────────────────
const db      = new Database(DB_CONFIG)
await db.initialize()
const repo    = new SessionRepository(db)
const syncSvc = new SyncService(repo)

// ── DI 組裝 ─────────────────────────────────────────────────────────
const registry = new ProviderRegistry()
registry.register(new ClaudeProvider())
registry.register(new CodexProvider())
registry.register(new GeminiProvider())

// ── MIME types ──────────────────────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript',
  '.css':  'text/css',
  '.json': 'application/json',
}

// ── Helpers ─────────────────────────────────────────────────────────
const json = (res, data, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(data))
}

const qs = (url, key, fallback) => url.searchParams.get(key) ?? fallback

// ── Server ──────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)

  // ── /api/usage ──────────────────────────────────────────────────
  if (url.pathname === '/api/usage') {
    try {
      const results = await registry.scanAll()
      syncSvc.sync(results)          // fire-and-forget, never blocks response
      json(res, { ok: true, data: results, scannedAt: new Date().toISOString() })
    } catch (err) {
      json(res, { ok: false, error: err.message }, 500)
    }
    return
  }

  // ── /api/reports/* ──────────────────────────────────────────────
  if (url.pathname === '/api/reports/top-sessions') {
    try {
      const period = qs(url, 'period', 'day')
      const limit  = Number(qs(url, 'limit', '10'))
      json(res, { ok: true, data: await repo.getTopSessions(period, limit) })
    } catch (err) { json(res, { ok: false, error: err.message }, 500) }
    return
  }

  if (url.pathname === '/api/reports/daily') {
    try {
      const days = Number(qs(url, 'days', '30'))
      json(res, { ok: true, data: await repo.getDailyUsage(days) })
    } catch (err) { json(res, { ok: false, error: err.message }, 500) }
    return
  }

  if (url.pathname === '/api/reports/weekly') {
    try {
      const weeks = Number(qs(url, 'weeks', '12'))
      json(res, { ok: true, data: await repo.getWeeklyUsage(weeks) })
    } catch (err) { json(res, { ok: false, error: err.message }, 500) }
    return
  }

  if (url.pathname === '/api/reports/monthly') {
    try {
      const months = Number(qs(url, 'months', '12'))
      json(res, { ok: true, data: await repo.getMonthlyUsage(months) })
    } catch (err) { json(res, { ok: false, error: err.message }, 500) }
    return
  }

  // ── Static files ────────────────────────────────────────────────
  let filePath = url.pathname === '/' ? '/index.html' : url.pathname
  filePath = path.join(PUBLIC_DIR, filePath)

  try {
    const content = await fs.readFile(filePath)
    const ext = path.extname(filePath)
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'text/plain' })
    res.end(content)
  } catch {
    res.writeHead(404)
    res.end('Not found')
  }
})

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n[ERROR] Port ${PORT} is already in use.`)
    console.error(`Find and stop the existing process:`)
    console.error(`  Windows:  Stop-Process -Id (netstat -ano | findstr :${PORT} | Select-String LISTENING) ...`)
    console.error(`  or run:   npx kill-port ${PORT}`)
    process.exit(1)
  }
  throw err
})

server.listen(PORT, () => {
  console.log(`AI Token Monitor running → http://localhost:${PORT}`)
  console.log(`Dashboard            → http://localhost:${PORT}/dashboard.html`)
  console.log(`Press Ctrl+C to stop`)
})

const shutdown = () => {
  server.close(() => {
    console.log('\nServer stopped.')
    process.exit(0)
  })
}
process.on('SIGINT',  shutdown)
process.on('SIGTERM', shutdown)
