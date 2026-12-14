#!/usr/bin/env bun
import app from '../hono-app'
import { SSEService } from '../services/sseService'
import { SessionService } from '../services/sessionService'

const port = Number(process.env.PORT || 8921)

/**
 * Bun server using Hono framework
 */
export const bunServer = Bun.serve({
  port,
  idleTimeout: 180, // 3 minutes for SSE connections
  fetch: app.fetch,
})

console.log(`Backend server running at http://localhost:${port}`)

// Start SSE Heartbeat
SSEService.startHeartbeat()

let shuttingDown = false
async function gracefulShutdown(signal: string) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`Received ${signal}, flushing dirty sessions and shutting down...`)
  SSEService.stopHeartbeat()
  try {
    await SessionService.flushAll()
  } catch (err) {
    console.error('Error flushing sessions on shutdown:', err)
  }
  bunServer.stop()
  process.exit(0)
}

process.on('SIGINT', () => void gracefulShutdown('SIGINT'))
process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'))
