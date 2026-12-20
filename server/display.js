const cards = ["breast", "bottle", "diaper", "sleep", "day", "next"]
const shortcuts = [
  "breast_left",
  "breast_right",
  "bottle",
  "diaper",
  "nap",
  "night",
  "temperature",
  "care",
  "pump",
  "clothes_change",
  "irritation",
  "regurgitation",
  "vitamin",
  "observation"
]

function list(value, allowed) {
  return (
    Array.isArray(value) &&
    value.length <= allowed.length &&
    new Set(value).size === value.length &&
    value.every((key) => allowed.includes(key))
  )
}

function valid(data) {
  const keys = ["favorites", "order", "wide", "hidden", "tiles", "visible", "night", "start", "end"]
  const time = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
  return (
    data &&
    typeof data === "object" &&
    Object.keys(data).every((key) => keys.includes(key)) &&
    typeof data.favorites === "string" &&
    /^[0-9,; ]{0,50}$/.test(data.favorites) &&
    list(data.order, cards) &&
    data.order.length === cards.length &&
    list(data.hidden, cards) &&
    list(data.wide, cards) &&
    list(data.tiles, shortcuts) &&
    [0, 2, 4, 6, 8, 10, 12, 14].includes(data.visible) &&
    typeof data.night === "boolean" &&
    time(data.start) &&
    time(data.end)
  )
}

export function registerDisplay(app, db) {
  db.exec(`CREATE TABLE IF NOT EXISTS display_preferences (
    baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
    owner INTEGER NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (baby_id,owner)
  )`)
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='parent_accounts'").get())
    db.exec(`
  CREATE TRIGGER IF NOT EXISTS remove_parent_display AFTER DELETE ON parent_accounts
  BEGIN DELETE FROM display_preferences WHERE owner=OLD.id; END;`)
  const select = db.prepare("SELECT revision,data FROM display_preferences WHERE baby_id=? AND owner=?")
  const insert = db.prepare("INSERT OR IGNORE INTO display_preferences VALUES(?,?,1,?)")
  const update = db.prepare(
    "UPDATE display_preferences SET revision=revision+1,data=? WHERE baby_id=? AND owner=? AND revision=?"
  )
  const path = "/api/journal/display"
  function scope(req, res, next) {
    const owner = req.parent?.id ?? 0
    const stamp = db.prepare("SELECT created_at FROM babies WHERE id=?").get(req.babyId)?.created_at
    if (req.get("X-Display-Owner") !== String(owner) || !stamp || req.get("X-Profile-Stamp") !== stamp)
      return res.status(409).json({ code: "display_context_changed" })
    res.locals.owner = owner
    next()
  }
  app.get(path, scope, (req, res) => {
    const row = select.get(req.babyId, res.locals.owner)
    res.json(row ? { revision: row.revision, data: JSON.parse(row.data) } : { revision: 0, data: null })
  })
  app.put(path, scope, (req, res) => {
    const { revision, data } = req.body ?? {}
    if (!Number.isSafeInteger(revision) || revision < 0 || !valid(data))
      return res.status(400).json({ code: "invalid_payload" })
    const json = JSON.stringify(data)
    const result =
      revision === 0
        ? insert.run(req.babyId, res.locals.owner, json)
        : update.run(json, req.babyId, res.locals.owner, revision)
    if (!result.changes) return res.status(409).json({ code: "display_conflict" })
    res.json({ revision: revision + 1, data })
  })
}
