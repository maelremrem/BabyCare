import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { createDatabase } from "./database.js"
import { backupDatabase, restoreBackup, verifyBackup } from "./backups.js"

test("sauvegarde WAL, rétention et restauration vérifiée sans écrasement", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "babycare-backup-test-"))
  const db = createDatabase(path.join(directory, "live.db"))
  try {
    db.prepare("UPDATE babies SET name = 'Sauvegardé' WHERE id = 1").run()
    const snapshot = await backupDatabase(db, { keep: 2 })
    db.prepare("UPDATE babies SET name = 'Modifié' WHERE id = 1").run()
    const restoredPath = path.join(directory, "restored.db")
    await restoreBackup(snapshot, restoredPath)
    const restored = createDatabase(restoredPath)
    try { assert.equal(restored.prepare("SELECT name FROM babies WHERE id = 1").get().name, "Sauvegardé") } finally { restored.close() }
    await assert.rejects(restoreBackup(snapshot, restoredPath), /EEXIST/)
    await backupDatabase(db, { keep: 2 })
    await backupDatabase(db, { keep: 2 })
    assert.equal(fs.readdirSync(path.join(directory, "backups")).length, 2)
    const invalid = path.join(directory, "invalid.db")
    fs.writeFileSync(invalid, "not a database")
    assert.throws(() => verifyBackup(invalid))
    await assert.rejects(restoreBackup(invalid, path.join(directory, "bad-restore.db")))
    assert.equal(fs.existsSync(path.join(directory, "bad-restore.db")), false)
  } finally { db.close(); fs.rmSync(directory, { recursive: true, force: true }) }
})

test("restores the verified NAS replica into a fresh database",async()=>{
  const {scheduledBackup}=await import("./backups.js")
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"babycare-nas-"))
  const db=createDatabase(path.join(root,"test.db"))
  try {
    const destination=path.join(root,"replica")
    fs.mkdirSync(destination)
    db.prepare("UPDATE babies SET name='Test'").run()
    await scheduledBackup(db,destination)
    const restored=path.join(root,"restored.db")
    await restoreBackup(path.join(destination,fs.readdirSync(destination)[0]),restored)
    const copy=createDatabase(restored)
    try {assert.equal(copy.prepare("SELECT name FROM babies").get().name,"Test")}finally{copy.close()}
  } finally {db.close();fs.rmSync(root,{recursive:true,force:true})}
})

test("scheduled backups check the previous retained copy for corruption",async()=>{
  const {scheduledBackup,backupStatus}=await import("./backups.js")
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"babycare-verify-"))
  const db=createDatabase(path.join(root,"test.db"))
  try{
    const first=await backupDatabase(db)
    fs.writeFileSync(first,"corrupt")
    await assert.rejects(scheduledBackup(db,null))
    assert.equal(backupStatus.error,true)
    const files=fs.readdirSync(path.dirname(first))
    assert.equal(files.length,2)
    verifyBackup(path.join(path.dirname(first),files.find(name=>name!==path.basename(first))))
  }finally{db.close();fs.rmSync(root,{recursive:true,force:true})}
})
