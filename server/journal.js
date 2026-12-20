import crypto from "node:crypto"
import { nowIso, sendApiError } from "./constants.js"
import { parseEvent } from "./repository.js"
import { notificationDevice } from "./notification-context.js"

const columns = [
  "id",
  "baby_id",
  "type",
  "status",
  "started_at",
  "ended_at",
  "duration_seconds",
  "value_real",
  "value_text",
  "notes",
  "metadata",
  "created_at",
  "updated_at",
  "caregiver"
]

export function migrateJournal(db) {
  if (!db.pragma("table_info(events)").some((c) => c.name === "caregiver"))
    db.exec("ALTER TABLE events ADD COLUMN caregiver TEXT")
  db.exec(`
    CREATE TABLE IF NOT EXISTS journal_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
      event_id INTEGER NOT NULL, operation TEXT NOT NULL, snapshot TEXT NOT NULL, restored_at TEXT,
      logged_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS journal_baby ON journal_log(baby_id,id);
    CREATE TABLE IF NOT EXISTS submissions (
      baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE, request_id TEXT NOT NULL,
      event_id INTEGER NOT NULL, device TEXT, fingerprint TEXT NOT NULL, submitted_at INTEGER NOT NULL,
      PRIMARY KEY (baby_id,request_id)
    );
    CREATE INDEX IF NOT EXISTS recent_submissions ON submissions(baby_id,submitted_at);
    CREATE TABLE IF NOT EXISTS integration_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
      name TEXT NOT NULL, digest TEXT NOT NULL UNIQUE, control INTEGER NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mini_devices (
      key_id INTEGER PRIMARY KEY REFERENCES integration_keys(id) ON DELETE CASCADE,
      settings TEXT, board TEXT, firmware TEXT, last_seen TEXT
    );
  `)
  for (const op of ["INSERT", "UPDATE", "DELETE"]) {
    const row = op === "INSERT" ? "NEW" : "OLD"
    db.exec(`CREATE TRIGGER IF NOT EXISTS journal_${op} AFTER ${op} ON events
      WHEN EXISTS (SELECT 1 FROM babies WHERE id=${row}.baby_id) BEGIN
        INSERT INTO journal_log (baby_id,event_id,operation,snapshot)
        VALUES (${row}.baby_id, ${row}.id, '${op}', json_object(${columns.map((c) => `'${c}',${row}.${c}`).join(",")}));
      END;`)
  }
}

export function attachCaregiver(req, res, next) {
  if(req.parent){req.caregiver=req.parent.name; return next()}
  try {
    req.caregiver =
      decodeURIComponent(req.get("X-Caregiver") || "")
        .trim()
        .slice(0, 60) || null
    next()
  } catch {
    sendApiError(res, 400, "invalid_payload")
  }
}

export function submitEvent(db, req, res, insert) {
  const stamp = req.get("X-Profile-Stamp")
  if (stamp && stamp !== db.prepare("SELECT created_at FROM babies WHERE id=?").get(req.babyId)?.created_at)
    return sendApiError(res, 409, "baby_not_found")
  const key = req.get("Idempotency-Key")
  const device = notificationDevice(req)
  if (key && !/^[a-z0-9_-]{16,80}$/i.test(key)) return sendApiError(res, 400, "invalid_payload")
  const { started_at, ...data } = req.body
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify([req.path, data]))
    .digest("hex")
  const result = db
    .transaction(() => {
      const id = req.babyId
      if (key) {
        const prior = db.prepare("SELECT * FROM submissions WHERE baby_id=? AND request_id=?").get(id, key)
        if (prior) return prior.fingerprint === hash ? { id: prior.event_id, replay: true } : null
        if (
          device && req.get("X-Confirm-Duplicate") !== "1" &&
          db
            .prepare(
              `SELECT 1 FROM submissions s JOIN events e ON e.id=s.event_id
        WHERE s.baby_id=? AND s.device<>? AND s.fingerprint=? AND s.submitted_at>?
        AND abs(julianday(e.started_at)-julianday(?))*86400 < 12`
            )
            .get(id, device, hash, req.get("X-Offline-Replay") === "1" ? 0 : Date.now() - 12000, started_at || nowIso())
        )
          return null
      }
      if (req.get("X-Offline-Replay") === "1" && req.body.ended_at &&
          db.prepare(`SELECT 1 FROM events WHERE baby_id=? AND type IN ('nap','breast_left','breast_right')
            AND started_at < ? AND (status='running' OR ended_at > ?)`).get(id, req.body.ended_at, started_at))
        return { timerConflict: true }
      const expected = req.get("X-Expected-Timer")
      if (expected !== undefined && req.path.endsWith("/start")) {
        const active = db.prepare("SELECT id FROM events WHERE baby_id=? AND status='running'").get(id)
        if (expected !== String(active?.id ?? 0)) return { changed: true }
      }
      if (
        req.path.endsWith("/start") &&
        req.body.type === "nap" &&
        db.prepare("SELECT 1 FROM events WHERE baby_id=? AND type='nap' AND status='running'").get(id)
      )
        return { sleeping: true }
      if (
        req.body.type === "tooth" &&
        db
          .prepare("SELECT 1 FROM events WHERE baby_id=? AND type='tooth' AND value_text=?")
          .get(id, req.body.value_text)
      )
        return null
      const eventId = insert().lastInsertRowid
      if (key)
        db.prepare("INSERT INTO submissions VALUES (?,?,?,?,?,?)").run(id, key, eventId, device, hash, Date.now())
      return { id: eventId }
    })
    .immediate()
  if (result?.changed) return sendApiError(res, 409, "event_changed")
  if (result?.timerConflict) return res.status(409).json({ code: "timer_overlap", error: "Overlapping timer" })
  if (result?.sleeping) return res.status(409).json({ code: "already_sleeping", error: "Already sleeping" })
  const event = result && db.prepare("SELECT * FROM events WHERE baby_id=? AND id=?").get(req.babyId, result.id)
  if (!event)
    return res.status(409).json({ code: "possible_duplicate", error: "Possible duplicate. Check history." })
  res.status(result.replay ? 200 : 201).json(req.integration?.mini ? {id:event.id,type:event.type} : parseEvent(event))
}

export function registerJournal(app, db) {
  app.get("/api/journal/log", (req, res) => {
    const trash = req.query.trash === "1"
    const rows = db
      .prepare(
        `SELECT * FROM journal_log WHERE baby_id=? AND id<? AND logged_at>=datetime('now','-30 days')
      ${trash ? "AND operation='DELETE' AND restored_at IS NULL" : ""} ORDER BY id DESC LIMIT 50`
      )
      .all(req.babyId, Number(req.query.before) || Number.MAX_SAFE_INTEGER)
    res.json(rows.map(({ snapshot, ...entry }) => ({ ...entry, event: parseEvent(JSON.parse(snapshot)) })))
  })

  app.post("/api/journal/log/:id/restore", (req, res) => {
    const restore = db.transaction(() => {
      const row = db
        .prepare(
          `SELECT * FROM journal_log WHERE id=? AND baby_id=? AND operation='DELETE'
        AND restored_at IS NULL AND logged_at>=datetime('now','-30 days')`
        )
        .get(req.params.id, req.babyId)
      if (!row) return false
      const event = JSON.parse(row.snapshot)
      if (
        event.type === "tooth" &&
        db
          .prepare("SELECT 1 FROM events WHERE baby_id=? AND type='tooth' AND value_text=?")
          .get(req.babyId, event.value_text)
      )
        return false
      if (
        event.status === "running" &&
        db.prepare("SELECT 1 FROM events WHERE baby_id=? AND status='running'").get(req.babyId)
      )
        return false
      db.prepare(
        `INSERT INTO events (${columns.join(",")}) VALUES (${columns.map((c) => "@" + c).join(",")})`
      ).run({ ...event, updated_at: nowIso() })
      db.prepare("UPDATE journal_log SET restored_at=? WHERE id=?").run(nowIso(), row.id)
      return true
    })
    if (!restore.immediate()) return sendApiError(res, 409, "event_not_found")
    res.status(204).end()
  })
}
