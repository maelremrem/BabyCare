import crypto from "node:crypto"

const normalize = (name) => name.trim().normalize("NFKC").toLowerCase()
const hash = (password, salt) => crypto.scryptSync(password, salt, 64)

export function parentStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS parent_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, login TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    salt BLOB NOT NULL, verifier BLOB NOT NULL
  )`)
  return {
    verify(name, password) {
      if (
        typeof name !== "string" ||
        name.length > 60 ||
        typeof password !== "string" ||
        password.length > 1024
      )
        return null
      const row = db.prepare("SELECT * FROM parent_accounts WHERE login=?").get(normalize(name))
      const candidate = hash(password, row?.salt ?? Buffer.alloc(16))
      return row && crypto.timingSafeEqual(row.verifier, candidate) ? { id: row.id, name: row.name } : null
    },
    exists() {
      return Boolean(db.prepare("SELECT 1 FROM parent_accounts LIMIT 1").get())
    },
    routes(app, auth) {
      app.use("/api/auth/parents", (req, res, next) => {
        if (!auth.enabled() || !auth.session(req) || auth.session(req).parent) return res.sendStatus(403)
        next()
      })
      app.get("/api/auth/parents", (_req, res) =>
        res.json(db.prepare("SELECT id,name FROM parent_accounts ORDER BY login").all())
      )
      app.post("/api/auth/parents", (req, res) => {
        const { name, password } = req.body || {}
        if (
          typeof name !== "string" ||
          name.length > 60 ||
          !normalize(name) ||
          /[\p{Cc}\p{Cf}]/u.test(name) ||
          typeof password !== "string" ||
          password.length < 12 ||
          password.length > 256 ||
          password.trim() !== password
        )
          return res.sendStatus(400)
        const salt = crypto.randomBytes(16)
        const result = db
          .prepare("INSERT OR IGNORE INTO parent_accounts(login,name,salt,verifier) VALUES (?,?,?,?)")
          .run(normalize(name), name.trim(), salt, hash(password, salt))
        if (!result.changes) return res.sendStatus(409)
        res.status(201).json({ id: result.lastInsertRowid, name: name.trim() })
      })
      app.delete("/api/auth/parents/:id", (req, res) => {
        const id = Number(req.params.id)
        if (
          !Number.isSafeInteger(id) ||
          !db.prepare("DELETE FROM parent_accounts WHERE id=?").run(id).changes
        )
          return res.sendStatus(404)
        auth.revokeParents(id)
        res.status(204).end()
      })
    }
  }
}
