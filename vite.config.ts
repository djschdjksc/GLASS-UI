import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { spawn } from 'child_process'
import http from 'http'
import path from 'path'

let isSpawningPrint = false
let isSpawningDb = false

function checkEndpointAlive(url: string, timeoutMs = 1800): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume()
      resolve(res.statusCode === 200)
    })
    req.setTimeout(timeoutMs, () => {
      req.destroy()
      resolve(false)
    })
    req.on('error', () => {
      resolve(false)
    })
  })
}

function spawnPythonServer(scriptRelPath: string) {
  const scriptAbs = path.resolve(__dirname, scriptRelPath)
  try {
    const proc = spawn('python', [scriptAbs], {
      cwd: __dirname,
      stdio: 'ignore',
      detached: true,
      shell: false,
      windowsHide: true,
    })
    proc.on('error', () => {
      // Fallback to pythonw if python alias differs
      try {
        const fallback = spawn('pythonw', [scriptAbs], {
          cwd: __dirname,
          stdio: 'ignore',
          detached: true,
          shell: false,
          windowsHide: true,
        })
        fallback.unref()
      } catch {}
    })
    proc.unref()
  } catch {}
}

async function ensurePrintServer(verbose = false): Promise<boolean> {
  const alive = await checkEndpointAlive('http://127.0.0.1:5005/api/status')
  if (alive) {
    if (verbose) {
      console.log('\x1b[32m%s\x1b[0m', '⚡ [Print Engine] Python PyQt6 Native Server active on http://127.0.0.1:5005')
    }
    return true
  }
  if (isSpawningPrint) return false
  isSpawningPrint = true
  try {
    console.log('\x1b[33m%s\x1b[0m', '⚡ [Print Engine] Spawning Python PyQt6 Native Server (port 5005)...')
    spawnPythonServer('server/native_print_server.py')
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 300))
      if (await checkEndpointAlive('http://127.0.0.1:5005/api/status', 1000)) {
        console.log('\x1b[32m%s\x1b[0m', '⚡ [Print Engine] Ready on http://127.0.0.1:5005')
        return true
      }
    }
    return false
  } finally {
    isSpawningPrint = false
  }
}

async function ensureDbServer(verbose = false): Promise<boolean> {
  const alive = await checkEndpointAlive('http://127.0.0.1:5006/api/db/status')
  if (alive) {
    if (verbose) {
      console.log('\x1b[32m%s\x1b[0m', '⚡ [DB Engine] SQLite High-Speed DB Server active on http://127.0.0.1:5006')
    }
    return true
  }
  if (isSpawningDb) return false
  isSpawningDb = true
  try {
    console.log('\x1b[33m%s\x1b[0m', '⚡ [DB Engine] Spawning SQLite High-Speed DB Server (port 5006)...')
    spawnPythonServer('server/db_server.py')
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 250))
      if (await checkEndpointAlive('http://127.0.0.1:5006/api/db/status', 1000)) {
        console.log('\x1b[32m%s\x1b[0m', '⚡ [DB Engine] Ready on http://127.0.0.1:5006')
        return true
      }
    }
    return false
  } finally {
    isSpawningDb = false
  }
}

// Automatically ensures the PyQt6 Print Server (port 5005) & SQLite DB Server (port 5006) are always running
function autoStartPythonPrintEngine(): Plugin {
  let watchdogTimer: ReturnType<typeof setInterval> | null = null

  return {
    name: 'auto-start-python-print-engine',
    configureServer(server) {
      ensurePrintServer(true)
      ensureDbServer(true)

      // Continuous self-healing watchdog every 5 seconds
      if (!watchdogTimer) {
        watchdogTimer = setInterval(() => {
          ensurePrintServer(false)
          ensureDbServer(false)
        }, 5000)
        watchdogTimer.unref?.()
      }

      // On-demand wakeup middleware for the frontend
      server.middlewares.use('/api/wakeup-print-server', async (_req, res) => {
        const [printOk, dbOk] = await Promise.all([
          ensurePrintServer(false),
          ensureDbServer(false),
        ])
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Access-Control-Allow-Origin', '*')
        res.statusCode = 200
        res.end(JSON.stringify({ ok: printOk, printServer: printOk, dbServer: dbOk }))
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), autoStartPythonPrintEngine()],
  server: {
    host: true,
    port: 5173,
    open: true,
  },
})

