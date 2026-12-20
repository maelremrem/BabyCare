import { registerMini, registerMiniSettings } from "./mini.js"
import crypto from "node:crypto"
import { nowIso, sendApiError } from "./constants.js"
import { parseEvent } from "./repository.js"
import { midnight, periodStats, inventory, nextBottle } from "./metrics.js"
import { backupStatus } from "./backups.js"
import spec from "./openapi.json" with { type: "json" }

const digest = (value) => crypto.createHash("sha256").update(value).digest("hex")

export function readWindow(db, id, days = 8, now = new Date()) {
  const since = midnight(now, 1 - days).toISOString()
  return db
    .prepare(
      `SELECT * FROM events WHERE baby_id=@id AND (
    started_at>=@since OR ended_at>=@since OR status='running' OR type IN ('tooth','milestone','stock','reminder','food')
    OR (type='bottle' AND started_at >= (SELECT max(started_at) FROM events WHERE baby_id=@id AND type='stock' AND value_text='milk'))
    OR (type='diaper' AND started_at >= (SELECT max(started_at) FROM events WHERE baby_id=@id AND type='stock' AND value_text='diapers')))
    ORDER BY started_at DESC, id DESC`
    )
    .all({ id, since })
    .map(parseEvent)
}

export function overview(db, id, now = new Date()) {
  const rows = readWindow(db, id, 8, now)
  const last = (type) =>
    db
      .prepare(
        "SELECT started_at FROM events WHERE baby_id=? AND type=? AND started_at<=? ORDER BY started_at DESC LIMIT 1"
      )
      .get(id, type, now.toISOString())?.started_at || null
  const today = periodStats(rows, midnight(now), midnight(now, 1), now)
  const timer = rows.find((e) => e.status === "running")
  return {
    baby_id: id,
    last_bottle: last("bottle"),
    daily_milk: today.volume,
    last_diaper: last("diaper"),
    sleeping: timer?.type === "nap",
    sleep_today: Math.round(today.sleep),
    daily_diapers: today.diapers,
    milk_stock: inventory(rows, "milk", now),
    diaper_stock: inventory(rows, "diapers", now),
    next_bottle: nextBottle(rows, now),
    timer: timer ? {
      id: timer.id, type: timer.type, started_at: timer.started_at,
      ...(timer.type === "nap" ? { sleep_kind: timer.metadata?.sleep_kind === "night" ? "night" : "nap" } : {})
    } : null
  }
}

export function registerKeyManagement(app, db, service) {
  registerMiniSettings(app, db)
  app.get("/api/journal/dashboard", (req, res) => {
    const reminders = db
      .prepare(
        `SELECT * FROM events WHERE baby_id=? AND type='reminder'
      AND coalesce(json_extract(metadata,'$.done'),'') != 'yes' ORDER BY json_extract(metadata,'$.due')`
      )
      .all(req.babyId)
      .map(parseEvent)
    res.json({ ...overview(db, req.babyId), reminders })
  })
  app.get("/api/journal/window", (req, res) => res.json(readWindow(db, req.babyId, 193)))
  app.get("/api/journal/diagnostics", (req, res) =>
    res.json({
      version: service.currentVersion,
      node: process.version,
      uptime: Math.floor(process.uptime()),
      database_bytes: db.pragma("page_count", { simple: true }) * db.pragma("page_size", { simple: true }),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      backup: backupStatus,
      events: db.prepare("SELECT count(*) n FROM events WHERE baby_id=?").get(req.babyId).n
    })
  )
  app.get("/api/journal/keys", (req, res) =>
    res.json(
      db
        .prepare(
          "SELECT k.id,k.name,k.control,k.created_at,m.key_id AS mini,m.settings,m.last_seen,m.firmware,m.board FROM integration_keys k LEFT JOIN mini_devices m ON m.key_id=k.id WHERE k.baby_id=? ORDER BY k.id DESC"
        )
        .all(req.babyId)
        .map((row) => ({ ...row, settings: JSON.parse(row.settings) }))
    )
  )
  app.post("/api/journal/keys", (req, res) => {
    const { name, control } = req.body || {}
    if (typeof name !== "string" || !name.trim() || name.length > 60 || typeof control !== "boolean")
      return sendApiError(res, 400, "invalid_payload")
    const mini = req.body.mini === true
    const key = (mini ? "bm_" : "bc_") + crypto.randomBytes(32).toString("base64url")
    db.transaction(() => {
      const result = db
        .prepare("INSERT INTO integration_keys(baby_id,name,control,digest,created_at) VALUES (?,?,?,?,?)")
        .run(req.babyId, name.trim(), Number(mini || control), digest(key), nowIso())
      if (mini) db.prepare("INSERT INTO mini_devices(key_id) VALUES (?)").run(result.lastInsertRowid)
    })()
    res.status(201).json({ key })
  })
  app.delete("/api/journal/keys/:id", (req, res) => {
    db.prepare("DELETE FROM integration_keys WHERE baby_id=? AND id=?").run(req.babyId, req.params.id)
    res.status(204).end()
  })
}

export function registerIntegrations(app, db, broadcastChange) {
  app.get("/api/v1/openapi.json", (_req, res) => res.json(spec))
  app.use("/api/v1", (req, res, next) => {
    res.set("Cache-Control", "no-store")
    const token = /^Bearer (b[cm]_[\w-]{43})$/.exec(req.get("Authorization") || "")?.[1]
    const key =
      token &&
      db
        .prepare(
          "SELECT k.id,k.baby_id,k.name,k.control,m.key_id AS mini FROM integration_keys k LEFT JOIN mini_devices m ON m.key_id=k.id WHERE digest=?"
        )
        .get(digest(token))
    if (!key) return res.status(401).json({ error: "Invalid token" })
    if (!key.control && !["GET", "HEAD"].includes(req.method))
      return res.status(403).json({ error: "Read-only key" })
    req.integration = { ...key, device: digest(token).slice(0, 32) }
    next()
  })
  registerMini(app, db, overview, broadcastChange)
  app.get("/api/v1/summary", (req, res) =>
    res.json({ ...overview(db, req.integration.baby_id), can_control: Boolean(req.integration.control) })
  )
  app.post("/api/v1/sleep/:action", (req, res) => {
    const { baby_id: id, name } = req.integration
    const action = req.params.action
    if (!["start", "stop"].includes(action)) return sendApiError(res, 400, "invalid_payload")
    const changed = db
      .transaction(() => {
        const current = db.prepare("SELECT * FROM events WHERE baby_id=? AND status='running'").get(id)
        const now = nowIso()
        if (action === "start") {
          if (current) return false
          const meta = { sleep_kind: req.body?.night === true ? "night" : "nap" }
          db.prepare(
            `INSERT INTO events(baby_id,type,status,started_at,created_at,updated_at,caregiver,metadata)
          VALUES (?,'nap','running',?,?,?,?,?)`
          ).run(id, now, now, now, name, JSON.stringify(meta))
        } else {
          if (current?.type !== "nap" || req.body?.id !== current.id) return false
          db.prepare(
            "UPDATE events SET status='completed',ended_at=?,duration_seconds=?,updated_at=? WHERE id=?"
          ).run(
            now,
            Math.max(0, Math.round((Date.parse(now) - Date.parse(current.started_at)) / 1000)),
            now,
            current.id
          )
        }
        return true
      })
      .immediate()
    if (!changed) return res.status(409).json({ error: "Timer changed" })
    broadcastChange()
    res.json({ ...overview(db, id), can_control: true })
  })
  app.use("/api/v1", (_req, res) => res.sendStatus(404))
}
