import fs from "node:fs"
import path from "node:path"
import { randomBytes } from "node:crypto"
import { listSnapshots, backupDatabase, verifyBackup, backupStatus } from "./backups.js"

const tables = [
  "babies",
  "events",
  "daily_care",
  "daily_care_validations",
  "bath_sessions",
  "bath_checks",
  "submissions",
  "journal_log"
]

function safetyCopy(db, directory) {
  const name =
    "babycare-" + new Date().toISOString().replaceAll(":", "-") + "-" + randomBytes(4).toString("hex") + ".db"
  const file = path.join(directory, name)
  fs.closeSync(fs.openSync(file + ".tmp", "wx", 0o600))
  try {
    db.prepare("VACUUM main INTO ?").run(file + ".tmp")
    verifyBackup(file + ".tmp")
    fs.renameSync(file + ".tmp", file)
    backupStatus.verified = new Date().toISOString()
  } finally {
    fs.rmSync(file + ".tmp", { force: true })
  }
}

function restore(db, directory, file) {
  verifyBackup(file)
  db.prepare("ATTACH DATABASE ? AS snapshot").run(file)
  try {
    const columns = new Map()
    for (const table of tables) {
      const live = db.pragma("main.table_info(" + table + ")").map((c) => c.name)
      const saved = db.pragma("snapshot.table_info(" + table + ")").map((c) => c.name)
      if (!live.length || live.length !== saved.length || live.some((c) => !saved.includes(c)))
        throw Error("Schema mismatch")
      columns.set(table, live.join(","))
    }
    if (!db.prepare("SELECT 1 FROM snapshot.babies LIMIT 1").get()) throw Error("Empty snapshot")
    // Keep the safety snapshot and the transaction in the same event-loop turn.
    safetyCopy(db, directory)
    db.transaction(() => {
      for (const table of [...tables].reverse()) if (table !== "babies") db.exec("DELETE FROM main." + table)
      // Preserve current credentials only for profiles with the same identity.
      db.exec(
        "DELETE FROM main.babies WHERE NOT EXISTS (SELECT 1 FROM snapshot.babies s WHERE s.id=main.babies.id AND s.created_at=main.babies.created_at)"
      )
      for (const [table, fields] of columns) {
        if (table === "journal_log") db.exec("DELETE FROM main.journal_log")
        const upsert =
          table === "babies"
            ? " WHERE true ON CONFLICT(id) DO UPDATE SET " +
              fields
                .split(",")
                .filter((c) => c !== "id")
                .map((c) => c + "=excluded." + c)
                .join(",")
            : ""
        db.exec(
          "INSERT INTO main." +
            table +
            " (" +
            fields +
            ") SELECT " +
            fields +
            " FROM snapshot." +
            table +
            upsert
        )
      }
      db.exec("DELETE FROM main.notification_actions")
      if (db.pragma("main.foreign_key_check").length) throw Error("Broken references")
    }).immediate()
  } finally {
    db.exec("DETACH DATABASE snapshot")
  }
}

export function registerMaintenance(app, db, auth) {
  const directory = path.join(path.dirname(db.name), "backups")
  const errors = []
  function log(code) {
    errors.unshift({ time: new Date().toISOString(), code })
    errors.length = Math.min(50, errors.length)
  }
  const route = "/api/maintenance"
  const files = () => listSnapshots(directory)
  let busy = false
  app.use(route, (req, res, next) => {
    if (!auth?.enabled() || req.parent) return res.status(403).json({ code: "family_password_required" })
    next()
  })
  app.get(route, (_req, res) => {
    res.json({
      errors,
      verified: backupStatus.verified,
      files: files().map((name) => {
        const info = fs.lstatSync(path.join(directory, name))
        return { name, date: info.mtime.toISOString(), bytes: info.size }
      })
    })
  })
  app.post(route + "/backup", async (_req, res) => {
    if (busy) return res.status(409).json({ code: "busy" })
    busy = true
    try {
      await backupDatabase(db)
      res.json({ ok: true })
    } catch {
      log("backup_failed")
      res.status(500).json({ code: "backup_failed" })
    } finally {
      busy = false
    }
  })
  app.post(route + "/restore", (req, res) => {
    if (busy) return res.status(409).json({ code: "busy" })
    const { name, confirm } = req.body ?? {}
    if (confirm !== "RESTORE" || !files().includes(name))
      return res.status(400).json({ code: "invalid_payload" })
    if (!auth.confirmFamily(req, res)) return
    try {
      restore(db, directory, path.join(directory, name))
      res.json({ ok: true })
    } catch {
      log("restore_failed")
      res.status(422).json({ code: "restore_failed" })
    }
  })
  return log
}
