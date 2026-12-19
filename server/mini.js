import { randomUUID } from "node:crypto"
import { nowIso, sendApiError } from "./constants.js"
import { createCompletedEvent } from "./events-routes.js"

export function registerMiniSettings(app, db) {
  app.put("/api/journal/keys/:id/mini", (req, res) => {
    const { fps, sensitivity, flip, animations, english } = req.body || {}
    if (
      ![5, 15, 30, 60].includes(fps) ||
      ![0, 1, 2].includes(sensitivity) ||
      ![flip, animations, english].every((value) => typeof value === "boolean")
    )
      return sendApiError(res, 400, "invalid_payload")
    const settings = { fps, sensitivity, flip, animations, english, revision: randomUUID() }
    const result = db
      .prepare(
        `UPDATE mini_devices SET settings=? WHERE key_id=?
      AND key_id IN (SELECT id FROM integration_keys WHERE baby_id=?)`
      )
      .run(JSON.stringify(settings), req.params.id, req.babyId)
    if (!result.changes) return res.sendStatus(404)
    res.json(settings)
  })
}

export function registerMini(app, db, overview, broadcastChange) {
  app.use("/api/v1/mini", (req, res, next) => {
    if (!req.integration.mini) return res.sendStatus(403)
    next()
  })
  app.get("/api/v1/mini", (req, res) => {
    const { baby_id: id, id: key } = req.integration
    const board = req.get("X-Mini-Board"),
      firmware = req.get("X-Mini-Version")
    if (
      ["xiao-esp32c3", "supermini-esp32c3"].includes(board) &&
      /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(firmware)
    ) {
      db.prepare(
        `UPDATE mini_devices SET board=?, firmware=?, last_seen=? WHERE key_id=?
        AND (last_seen IS NULL OR last_seen<? OR board<>? OR firmware<>?)`
      ).run(board, firmware, nowIso(), key, new Date(Date.now() - 60000).toISOString(), board, firmware)
    }
    const stats = overview(db, id)
    const last = db
      .prepare(
        "SELECT value_real FROM events WHERE baby_id=? AND type='bottle' AND started_at=? ORDER BY id DESC LIMIT 1"
      )
      .get(id, stats.last_bottle)
    const settings = db.prepare("SELECT settings FROM mini_devices WHERE key_id=?").get(key).settings
    res.json({
      name: db.prepare("SELECT name FROM babies WHERE id=?").get(id).name,
      daily_milk: Math.round(stats.daily_milk),
      last_ml: Math.round(last?.value_real || 0),
      last_bottle: stats.last_bottle,
      next_bottle: stats.next_bottle,
      sleep_id: stats.sleeping ? stats.timer.id : 0,
      sleep_start: stats.sleeping ? stats.timer.started_at : null,
      settings: JSON.parse(settings)
    })
  })
  app.post("/api/v1/mini/events", (req, res) => {
    const { ml, diaper } = req.body || {}
    if (
      !/^[a-f0-9]{32}$/.test(req.get("Idempotency-Key") || "") ||
      Object.keys(req.body || {}).length !== 1 ||
      !((Number.isInteger(ml) && ml >= 10 && ml <= 1000) || ["urine", "stool", "mixed"].includes(diaper))
    )
      return sendApiError(res, 400, "invalid_payload")
    req.body = ml ? { type: "bottle", value_real: ml } : { type: "diaper", metadata: { diaper_type: diaper } }
    req.babyId = req.integration.baby_id
    req.caregiver = req.integration.name
    req.headers["x-babycare-device"] = req.integration.device
    res.on("finish", () => {
      if (res.statusCode === 201) broadcastChange()
    })
    return createCompletedEvent(db, req, res)
  })
}
