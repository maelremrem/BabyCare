import { createApp } from "../server/app.js"
import { createAuth } from "../server/auth.js"
import { createDatabase } from "../server/database.js"

import fs from "node:fs"
import path from "node:path"
import os from "node:os"

const directory = fs.mkdtempSync(path.join(os.tmpdir(),"babycare-e2e-"))
const db = createDatabase(path.join(directory,"test.db"))
process.on("exit",()=>{db.close();fs.rmSync(directory,{recursive:true,force:true})})
process.once("SIGTERM",()=>process.exit(0))
process.once("SIGINT",()=>process.exit(0))
db.prepare("UPDATE babies SET name='Lou',feeding_type='bottle',bottle_enabled=1").run()
const add = db.prepare(
  "INSERT INTO events(baby_id,type,value_real,started_at,created_at,updated_at) VALUES (1,'bottle',150,?,?,?)"
)
for (let i = 1; i <= 16; i++) {
  const date = new Date(Date.now() - i * 10800000 + 1800000).toISOString()
  add.run(date, date, date)
}
createApp({ db, auth: createAuth({ directory: ".", password: "testing-123" }) }).listen(3217, "127.0.0.1")
