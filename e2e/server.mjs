import { createApp } from "../server/app.js"
import { createAuth } from "../server/auth.js"
import { createDatabase } from "../server/database.js"

const db = createDatabase(":memory:")
db.prepare("UPDATE babies SET name='Lou',feeding_type='bottle',bottle_enabled=1").run()
const add = db.prepare(
  "INSERT INTO events(baby_id,type,value_real,started_at,created_at,updated_at) VALUES (1,'bottle',150,?,?,?)"
)
for (let i = 1; i <= 16; i++) {
  const date = new Date(Date.now() - i * 10800000 + 1800000).toISOString()
  add.run(date, date, date)
}
createApp({ db, auth: createAuth({ directory: ".", password: "testing-123" }) }).listen(3217, "127.0.0.1")
