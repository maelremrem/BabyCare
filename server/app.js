import { registerMaintenance } from "./maintenance.js"
import { registerDisplay } from "./display.js"
import { attachCaregiver, registerJournal } from "./journal.js"
import { registerIntegrations, registerKeyManagement } from "./integrations.js"
import { registerReports } from "./reports.js"
import { installNotifications } from "./notifications.js"
import { registerRoutinesRoutes } from "./routines-routes.js"
import { registerEventsRoutes } from "./events-routes.js"
import { scheduledBackup, backupDatabase, backupExistingDatabase } from "./backups.js"
import { nowIso, sendApiError } from "./constants.js"
import { saveSetting } from "./repository.js"
import { registerProfileRoutes } from "./profile-routes.js"
import { registerExportRoutes } from "./export-routes.js"
import { installAuth, createAuth } from "./auth.js"
import express from "express"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { cleanupTemporaryData, createDatabase } from "./database.js"
import { createUpdateService } from "./update-service.js"

export function shouldUseIos15Build(userAgent = "") {
  const ios = userAgent.match(/(?:iPhone|iPad|iPod).*OS (\d+)[._]/i)
  if (ios) return Number(ios[1]) <= 15

  const android = userAgent.match(/Android[ /-](\d+)(?:\.(\d+))?/i)
  if (android) return Number(android[1]) < 12

  const safari = userAgent.match(/Version\/(\d+)(?:\.\d+)?[^\n]*Safari\//i)
  if (safari && !/(Chrome|Chromium|CriOS|Edg|OPR)\//i.test(userAgent)) {
    return Number(safari[1]) <= 15
  }

  return false
}

export function createApp({ db = createDatabase(), updateService = createUpdateService(), auth = createAuth({ directory: path.dirname(db.name) }) } = {}) {
  const app = express()
  const changeStreams = new Set()
  app.disable("x-powered-by")
  app.use(express.json({ limit: "100kb" }))
  const notifications = express.Router()
  installNotifications(app, db, notifications)
  registerIntegrations(app, db, broadcastChange)
  function checkStream(stream) {
    if (!auth?.enabled() || auth.session(stream.req)) return true
    changeStreams.delete(stream)
    stream.end("event: session-ended\ndata: {}\n\n")
    return false
  }
  app.use("/api/auth", (req, res, next) => {
    if (req.method !== "GET") res.on("finish", () => changeStreams.forEach(checkStream))
    next()
  })
  if (auth) installAuth(app, auth, db)
  app.use("/api", attachCaregiver)
  app.use("/api", (request, response, next) => {
    response.setHeader("Cache-Control", "no-store")
    const scoped = /^\/(events|routines|baths|alerts|export|journal)(\/|$)/.test(request.path) || request.path === "/settings/profile"
    const value = request.get("X-Baby-Id") ?? request.query.baby_id
    if (scoped && (!value || !/^\d+$/.test(String(value)))) return sendApiError(response, 400, "baby_context_required")
    if (value !== undefined) {
      const id = Number(value)
      if (!Number.isSafeInteger(id) || id < 1) return sendApiError(response, 400, "baby_context_required")
      if (!db.prepare("SELECT 1 FROM babies WHERE id = ?").get(id)) {
        if (scoped) return sendApiError(response, 404, "baby_not_found")
      } else request.babyId = id
    }
    next()
  })

  app.use(notifications)

  function broadcastChange() {
    const message = `event: change\ndata: ${JSON.stringify({ changed_at: nowIso() })}\n\n`
    changeStreams.forEach((stream) => { if (checkStream(stream)) stream.write(message) })
  }

  app.get("/api/changes", (request, response) => {
    response.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive"
    })
    response.flushHeaders()
    response.write("event: connected\ndata: {}\n\n")
    changeStreams.add(response)
    const heartbeat = setInterval(() => {
      if (!checkStream(response)) return
      response.write(": heartbeat\n\n")
    }, 25_000)
    heartbeat.unref()
    request.on("close", () => {
      clearInterval(heartbeat)
      changeStreams.delete(response)
    })
  })

  app.use((request, response, next) => {
    if (request.method !== "GET" && request.path.startsWith("/api/") && !["/api/maintenance/backup", "/api/journal/display"].includes(request.path)) {
      response.on("finish", () => {
        if (response.statusCode >= 200 && response.statusCode < 300) broadcastChange()
      })
    }
    next()
  })

  app.get("/api/health", (request, response) => {
    response.setHeader("Cache-Control", "no-store")
    response.json({ status: "ok", version: updateService.currentVersion })
  })

  app.get("/api/version", async (request, response, next) => {
    try {
      response.setHeader("Cache-Control", "no-store")
      response.json(await updateService.versionInfo({ force: request.query.refresh === "true" }))
    } catch (error) {
      next(error)
    }
  })

  app.get("/api/update/status", (request, response) => {
    response.setHeader("Cache-Control", "no-store")
    response.json(updateService.status())
  })

  app.post("/api/update", async (_request, response, next) => {
    try {
      const runningTimers = db.prepare("SELECT COUNT(*) AS count FROM events WHERE status = 'running'").get().count
      if (runningTimers > 0) return sendApiError(response, 409, "update_timer_running")
      await backupDatabase(db)
      const result = await updateService.requestUpdate()
      if (result.error) {
        const status = result.error === "update_not_configured" ? 503 : 409
        return sendApiError(response, status, result.error)
      }
      response.status(202).json(result)
    } catch (error) {
      next(error)
    }
  })

  app.post("/api/update/rollback", async (_request, response, next) => {
    try {
      const runningTimers = db.prepare("SELECT COUNT(*) AS count FROM events WHERE status = 'running'").get().count
      if (runningTimers > 0) return sendApiError(response, 409, "update_timer_running")
      await backupDatabase(db)
      const result = updateService.requestRollback()
      if (result.error) {
        const status = result.error === "update_not_configured" ? 503 : 409
        return sendApiError(response, status, result.error)
      }
      response.status(202).json(result)
    } catch (error) {
      next(error)
    }
  })

  registerProfileRoutes(app,db)
  registerDisplay(app,db)
  const logError = registerMaintenance(app,db,auth)
  app.locals.logError = logError

  app.delete("/api/database", async (request, response) => {
    await backupDatabase(db)
    const reset = db.transaction(() => {
      if (auth) db.prepare("DELETE FROM parent_accounts").run()
      db.prepare("DELETE FROM bath_checks").run()
      db.prepare("DELETE FROM bath_sessions").run()
      db.prepare("DELETE FROM daily_care_validations").run()
      db.prepare("DELETE FROM daily_care").run()
      db.prepare("DELETE FROM events").run()
      db.prepare("DELETE FROM notification_actions").run()
      db.prepare("DELETE FROM babies").run()
      db.prepare("DELETE FROM app_settings").run()
      db.prepare("DELETE FROM sqlite_sequence WHERE name NOT IN ('notification_actions','babies','events','integration_keys','journal_log')").run()
      saveSetting(db, "language_preference", "system")
      const timestamp = nowIso()
      const baby = db.prepare("INSERT INTO babies (name, birth_date, sex, accent_color, created_at, updated_at) VALUES ('', '', '', 'orange', ?, ?)").run(timestamp, timestamp)
      saveSetting(db, "active_baby_id", String(baby.lastInsertRowid))
    })
    reset()
    auth?.revokeParents()
    response.status(204).end()
  })

  registerJournal(app, db)
  registerKeyManagement(app, db, updateService)
  registerReports(app, db)
  registerEventsRoutes(app, db)

  registerRoutinesRoutes(app, db)

  registerExportRoutes(app,db)

  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const modernDistPath = path.join(projectRoot, "dist-modern")
  const ios15DistPath = path.join(projectRoot, "dist-ios15")
  const fallbackDistPath = path.join(projectRoot, "dist")
  const staticHandlers = new Map([modernDistPath, ios15DistPath, fallbackDistPath].map(dir => [
    dir, express.static(dir, {setHeaders(res, file) {
      const hashed = /-[a-zA-Z0-9_-]{8,}\.(js|css|woff2)$/.test(path.basename(file))
      res.setHeader("Cache-Control", hashed ? "public, max-age=31536000, immutable" : "no-cache")
    }})
  ]))
  app.use((request, response, next) => {
    if (request.path.startsWith("/api/")) return next()

    const useIos15 = shouldUseIos15Build(request.get("user-agent"))
    const selectedPath = useIos15 && fs.existsSync(ios15DistPath)
      ? ios15DistPath
      : fs.existsSync(modernDistPath)
        ? modernDistPath
        : fallbackDistPath

    response.setHeader("Vary", "User-Agent")
    return staticHandlers.get(selectedPath)(request, response, next)
  })
  app.use((request, response, next) => {
    if (request.method === "GET" && !request.path.startsWith("/api/")) {
      const selectedPath = shouldUseIos15Build(request.get("user-agent")) && fs.existsSync(ios15DistPath)
        ? ios15DistPath
        : fs.existsSync(modernDistPath)
          ? modernDistPath
          : fallbackDistPath
      const indexPath = path.join(selectedPath, "index.html")
      if (fs.existsSync(indexPath)) return response.set("Cache-Control","no-cache").sendFile(indexPath)
    }
    next()
  })

  app.use((error, _request, response, _next) => {
    if (error.type === "entity.parse.failed") return sendApiError(response, 400, "invalid_payload")
    if (error.type === "entity.too.large") return sendApiError(response, 413, "invalid_payload")
    logError(error.code?.startsWith?.("SQLITE_") ? "database_error" : "internal_error")
    console.error(error)
    sendApiError(response, 500, "internal_error")
  })

  return app
}

const isMainModule = process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))
if (isMainModule) {
  const databasePath = process.env.DATABASE_PATH || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data/babycare.db")
  await backupExistingDatabase(databasePath)
  const db = createDatabase(databasePath)
  cleanupTemporaryData(db)
  const app = createApp({ db })
  const runBackup = () => scheduledBackup(db).catch(() => {
    app.locals.logError("backup_failed")
    console.warn("Backup verification or replication failed")
  })
  if (process.env.BABYCARE_REPLICA_DIR) runBackup()
  const backupTimer = setInterval(() => {
    runBackup()
  }, 24 * 60 * 60 * 1000)
  backupTimer.unref()
  const cleanupTimer = setInterval(() => cleanupTemporaryData(db), 24 * 60 * 60 * 1000)
  cleanupTimer.unref()

  const port = Number(process.env.PORT) || 3000
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`BabyCare API disponible sur http://localhost:${port}`)
  })
  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Le port ${port} est déjà utilisé. Arrêtez l’ancien serveur BabyCare puis relancez npm run dev.`)
      process.exit(1)
    }
    throw error
  })
}
