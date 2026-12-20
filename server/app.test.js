import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import ExcelJS from "exceljs"
import fs from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { createApp, shouldUseIos15Build } from "./app.js"
import { createAuth } from "./auth.js"
import { createDatabase } from "./database.js"
import { eventFilters } from "./repository.js"

const clients = new Map()
async function fetch(url, init = {}) {
  const client = clients.get(new URL(url).origin)
  const response = await globalThis.fetch(url, { ...init, headers: {
    "X-BabyCare-Request": "1", "X-Baby-Id": String(client?.babyId || 1),
    ...(client ? { Cookie: client.cookie } : {}), ...init.headers
  } })
  if (client && response.ok && /\/api\/(settings|babies)/.test(url)) {
    const settings = await response.clone().json()
    if (settings.active_baby_id) client.babyId = settings.active_baby_id
  }
  return response
}

async function withServer(run, appOptions = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "babycare-test-"))
  const db = createDatabase(path.join(directory, "test.db"))
  const server = createApp({ db, auth: createAuth({ password: "test-password-for-babycare" }), ...appOptions }).listen(0, "127.0.0.1")
  await new Promise((resolve) => server.once("listening", resolve))
  const address = server.address()
  const baseUrl = `http://127.0.0.1:${address.port}`
  const login = await globalThis.fetch(`${baseUrl}/api/auth/session`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-BabyCare-Request": "1" },
    body: JSON.stringify({ password: "test-password-for-babycare" })
  })
  clients.set(baseUrl, { babyId: 1, cookie: login.headers.get("set-cookie").split(";")[0] })
  try {
    await run(baseUrl, db)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    db.close()
    clients.delete(baseUrl)
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

function updateServiceStub() {
  const idle = { state: "idle", progress: 0, command: "", message: "", targetVersion: null, updatedAt: null, canRollback: false, rollbackVersion: null, active: false }
  return {
    currentVersion: "0.1.0",
    status: () => idle,
    versionInfo: async () => ({ currentVersion: "0.1.0", enabled: true, updateAvailable: true, availableVersion: "0.2.0", releaseUrl: null, supported: true, status: idle }),
    requestUpdate: async () => ({ ...idle, state: "queued", active: true }),
    requestRollback: () => ({ error: "rollback_unavailable" })
  }
}

test("sélectionne le build compatible pour Safari et iPadOS 15", () => {
  const ipadMobile = "Mozilla/5.0 (iPad; CPU OS 15_7_9 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1"
  const ipadDesktop = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1"
  const recentIphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1"

  assert.equal(shouldUseIos15Build(ipadMobile), true)
  assert.equal(shouldUseIos15Build(ipadDesktop), true)
  assert.equal(shouldUseIos15Build(recentIphone), false)
})

async function getAvailablePort() {
  const server = net.createServer()
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

test("démarre aussi quand app.js est lancé via un lien symbolique", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "babycare-symlink-start-"))
  const linkedServer = path.join(directory, "app-link.js")
  const port = await getAvailablePort()
  fs.symlinkSync(path.resolve("server/app.js"), linkedServer)

  const child = spawn(process.execPath, [linkedServer], {
    env: {
      ...process.env,
      BABYCARE_UPDATE_ENABLED: "false",
      DATABASE_PATH: path.join(directory, "test.db"),
      PORT: String(port)
    },
    stdio: ["ignore", "pipe", "pipe"]
  })
  let output = ""
  let closed = false
  child.stdout.on("data", (chunk) => { output += chunk.toString() })
  child.stderr.on("data", (chunk) => { output += chunk.toString() })
  child.once("close", () => { closed = true })

  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(output || "Le serveur n’a pas démarré")), 5_000)
      child.stdout.on("data", () => {
        if (output.includes(`http://localhost:${port}`)) {
          clearTimeout(timeout)
          resolve()
        }
      })
      child.once("exit", (code, signal) => {
        clearTimeout(timeout)
        reject(new Error(`Processus terminé trop tôt (${code ?? signal}) : ${output}`))
      })
    })
  } finally {
    if (!closed) {
      child.kill()
      await new Promise((resolve) => child.once("close", resolve))
    }
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test("expose la version et bloque une mise à jour tant qu’un chrono existe", () => withServer(async (baseUrl) => {
  const version = await fetch(`${baseUrl}/api/version`).then((response) => response.json())
  assert.equal(version.currentVersion, "0.1.0")
  assert.equal(version.availableVersion, "0.2.0")

  await fetch(`${baseUrl}/api/events/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "nap" })
  })
  const blocked = await fetch(`${baseUrl}/api/update`, { method: "POST" })
  assert.equal(blocked.status, 409)
  assert.equal((await blocked.json()).code, "update_timer_running")
}, { updateService: updateServiceStub() }))

test("accepte une mise à jour sans chrono actif", () => withServer(async (baseUrl) => {
  const response = await fetch(`${baseUrl}/api/update`, { method: "POST" })
  assert.equal(response.status, 202)
  assert.equal((await response.json()).state, "queued")
}, { updateService: updateServiceStub() }))

test("crée et liste un événement instantané", () => withServer(async (baseUrl) => {
  const created = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "temperature", value_real: 37.2, notes: "Tout va bien" })
  })
  assert.equal(created.status, 201)

  const history = await fetch(`${baseUrl}/api/events`).then((response) => response.json())
  assert.equal(history.total, 1)
  assert.equal(history.events[0].value_real, 37.2)
  assert.equal(history.events[0].notes, "Tout va bien")
}))

test("filtre plusieurs types dans les pages, le total et l’export Excel", () => withServer(async (baseUrl) => {
  const created = []
  for (const [type, value_real] of [["bottle", 120], ["temperature", 37.2], ["diaper", null], ["bottle", 90]]) {
    const response = await fetch(`${baseUrl}/api/events`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, value_real, started_at: "2026-01-01T12:00:00.000Z" })
    })
    assert.equal(response.status, 201)
    created.push(await response.json())
  }
  const query = "types=bottle,temperature,bottle&type=diaper"
  const first = await fetch(`${baseUrl}/api/events?${query}&limit=2`).then((r) => r.json())
  const second = await fetch(`${baseUrl}/api/events?${query}&limit=2&offset=2`).then((r) => r.json())
  assert.equal(first.total, 3)
  assert.equal(second.total, 3)
  assert.deepEqual([...first.events, ...second.events].map((event) => event.id), [created[3].id, created[1].id, created[0].id])
  assert.equal(first.events.length, 2)
  assert.equal(second.events.length, 1)

  const response = await fetch(`${baseUrl}/api/export/xlsx?${query}&locale=en&limit=1&offset=1`)
  assert.equal(response.status, 200)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
  const sheet = workbook.getWorksheet("Events")
  assert.equal(sheet.rowCount, 4)
  assert.deepEqual([2, 3, 4].map((row) => sheet.getRow(row).getCell(5).value), ["Bottle", "Temperature", "Bottle"])

  const { where, params } = eventFilters({ types: "bottle,temperature,bottle", type: "diaper" }, 1)
  assert.equal(where.includes("bottle"), false)
  assert.deepEqual(Object.values(params), [1, "bottle", "temperature"])
}))

test("une sélection types vide remplace le filtre type sans restreindre l’historique", () => withServer(async (baseUrl) => {
  for (const type of ["diaper", "observation"]) {
    await fetch(`${baseUrl}/api/events`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type })
    })
  }
  for (const types of ["", " , , "]) {
    const query = new URLSearchParams({ types, type: "diaper" })
    const history = await fetch(`${baseUrl}/api/events?${query}`).then((r) => r.json())
    assert.equal(history.total, 2)
  }
  const single = await fetch(`${baseUrl}/api/events?type=diaper`).then((r) => r.json())
  assert.equal(single.total, 1)
  assert.equal(single.events[0].type, "diaper")
  assert.equal((await fetch(`${baseUrl}/api/events`).then((r) => r.json())).total, 2)
}))

test("ignore les noms invalides sans élargir une sélection types non vide", () => withServer(async (baseUrl) => {
  for (const type of ["diaper", "observation"]) {
    await fetch(`${baseUrl}/api/events`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type })
    })
  }
  const malicious = "diaper') OR 1=1 --"
  const mixed = ` diaper,unknown,${malicious},diaper `
  const { where, params } = eventFilters({ types: mixed }, 1)
  assert.deepEqual(Object.values(params), [1, "diaper"])
  assert.equal(where.includes(malicious), false)
  for (const [types, expected] of [[mixed, 1], ["unknown", 0], [malicious, 0], ["unknown,constructor,__proto__", 0]]) {
    const query = new URLSearchParams({ types, type: "diaper", locale: "en" })
    const history = await fetch(`${baseUrl}/api/events?${query}`).then((r) => r.json())
    assert.equal(history.total, expected, types)
    assert.equal(history.events.length, expected, types)
    const response = await fetch(`${baseUrl}/api/export/xlsx?${query}`)
    assert.equal(response.status, 200)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
    assert.equal(workbook.getWorksheet("Events").rowCount, expected + 1, types)
  }
}))

test("conserve puis termine un chrono", () => withServer(async (baseUrl) => {
  const started = await fetch(`${baseUrl}/api/events/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "breast_right" })
  }).then((response) => response.json())

  const running = await fetch(`${baseUrl}/api/events/running`).then((response) => response.json())
  assert.equal(running.length, 1)
  assert.equal(running[0].id, started.id)

  const stopped = await fetch(`${baseUrl}/api/events/${started.id}/stop`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ notes: "Bonne tétée" })
  }).then((response) => response.json())
  assert.equal(stopped.status, "completed")
  assert.equal(stopped.notes, "Bonne tétée")
  assert.ok(stopped.duration_seconds >= 0)
}))

test("démarrer un chrono termine le chrono actif du bébé", () => withServer(async (baseUrl) => {
  const first = await fetch(`${baseUrl}/api/events/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "breast_left" })
  }).then((response) => response.json())

  const second = await fetch(`${baseUrl}/api/events/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "nap" })
  }).then((response) => response.json())

  const running = await fetch(`${baseUrl}/api/events/running`).then((response) => response.json())
  const history = await fetch(`${baseUrl}/api/events`).then((response) => response.json())
  const completedFirst = history.events.find((event) => event.id === first.id)

  assert.equal(second.type, "nap")
  assert.equal(running.length, 1)
  assert.equal(running[0].id, second.id)
  assert.equal(completedFirst.status, "completed")
  assert.ok(completedFirst.ended_at)
  assert.ok(completedFirst.duration_seconds >= 0)
}))

test("modifie la durée d’un événement chronométré et recalcule sa fin", () => withServer(async (baseUrl) => {
  const started = await fetch(`${baseUrl}/api/events/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "breast_left" })
  }).then((response) => response.json())
  await fetch(`${baseUrl}/api/events/${started.id}/stop`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })

  const startedAt = "2026-08-30T10:00:00.000Z"
  const updated = await fetch(`${baseUrl}/api/events/${started.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ started_at: startedAt, duration_seconds: 900, notes: "Tétée corrigée" })
  }).then((response) => response.json())

  assert.equal(updated.duration_seconds, 900)
  assert.equal(updated.ended_at, "2026-08-30T10:15:00.000Z")
  assert.equal(updated.notes, "Tétée corrigée")
}))

test("diffuse les changements aux autres clients", () => withServer(async (baseUrl) => {
  const controller = new AbortController()
  const streamResponse = await fetch(`${baseUrl}/api/changes`, { signal: controller.signal })
  assert.match(streamResponse.headers.get("content-type"), /text\/event-stream/)
  const reader = streamResponse.body.getReader()
  const decoder = new TextDecoder()
  let received = decoder.decode((await reader.read()).value)

  await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "observation", notes: "Depuis un autre appareil" })
  })
  while (!received.includes("event: change")) {
    received += decoder.decode((await reader.read()).value)
  }

  assert.match(received, /event: change/)
  controller.abort()
}))

test("initialise et met à jour la checklist quotidienne", () => withServer(async (baseUrl) => {
  const care = await fetch(`${baseUrl}/api/routines/daily`).then((response) => response.json())
  assert.equal(care.length, 4)
  assert.deepEqual(care.map((item) => item.care_type), ["eyes", "face", "nose", "cord"])

  const updated = await fetch(`${baseUrl}/api/routines/daily/eyes`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ completed: true })
  }).then((response) => response.json())
  assert.equal(updated.completed, 1)
  assert.ok(updated.completed_at)
}))

test("n’attribue pas de durée aux soins et refuse de les chronométrer", () => withServer(async (baseUrl) => {
  const bath = await fetch(`${baseUrl}/api/baths`, { method: "POST" }).then((response) => response.json())
  const history = await fetch(`${baseUrl}/api/events`).then((response) => response.json())
  const bathEvent = history.events.find((event) => event.id === bath.event_id)
  assert.equal(bathEvent.duration_seconds, null)
  assert.equal(bathEvent.ended_at, null)

  const patched = await fetch(`${baseUrl}/api/events/${bath.event_id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ duration_seconds: 120 })
  })
  assert.equal(patched.status, 400)
  assert.equal((await patched.json()).code, "not_timer_event")
}))

test("initialise la checklist du bain dans l’ordre recommandé", () => withServer(async (baseUrl) => {
  const bath = await fetch(`${baseUrl}/api/baths`, { method: "POST" }).then((response) => response.json())

  assert.deepEqual(bath.items.map((item) => item.item), [
    "Préparation",
    "Fesses si souillées",
    "Mise à l’eau",
    "Tête",
    "Haut du corps",
    "Bas du corps",
    "Organes génitaux",
    "Fesses",
    "Rinçage",
    "Sortie du bain",
    "Séchage",
    "Cordon",
    "Couche",
    "Habillage"
  ])
}))

test("génère un export Excel filtrable", () => withServer(async (baseUrl) => {
  await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "diaper", metadata: { diaper_type: "mixed" } })
  })
  const response = await fetch(`${baseUrl}/api/export/xlsx?type=diaper&locale=en`)
  assert.equal(response.status, 200)
  assert.match(response.headers.get("content-type"), /spreadsheetml/)
  const workbookBuffer = Buffer.from(await response.arrayBuffer())
  assert.ok(workbookBuffer.byteLength > 1000)

  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(workbookBuffer)
  const sheet = workbook.getWorksheet("Events")
  assert.ok(sheet)
  assert.deepEqual(sheet.getRow(1).values.slice(1, 9), ["Date", "Start time", "End time", "Duration", "Type", "Value", "Detail", "Observation"])
  assert.equal(sheet.getRow(2).getCell(5).value, "Diaper")
  assert.equal(sheet.getRow(2).getCell(7).value, "Urine + Stool")
}))

test("gère le soin combiné, les irritations multiples et les observations", () => withServer(async (baseUrl) => {
  const combinedTimer = await fetch(`${baseUrl}/api/events/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "face_cord_care" })
  })
  assert.equal(combinedTimer.status, 400)

  const combined = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "face_cord_care" })
  })
  assert.equal(combined.status, 201)

  const bathTimer = await fetch(`${baseUrl}/api/events/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "bath" })
  })
  assert.equal(bathTimer.status, 400)

  const irritation = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "irritation",
      metadata: { locations: ["visage", "cou", "torse"] },
      notes: "Rougeur légère"
    })
  }).then((response) => response.json())
  assert.deepEqual(irritation.metadata.locations, ["visage", "cou", "torse"])

  const regurgitation = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "regurgitation",
      metadata: { amount: "large" },
      notes: "Après le biberon"
    })
  }).then((response) => response.json())
  assert.equal(regurgitation.type, "regurgitation")
  assert.deepEqual(regurgitation.metadata, { amount: "large" })

  const observation = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "observation", notes: "Bébé semble fatigué" })
  }).then((response) => response.json())
  assert.equal(observation.type, "observation")
  assert.equal(observation.notes, "Bébé semble fatigué")
}))

test("limite les températures entre 34 et 44 degrés", () => withServer(async (baseUrl) => {
  const tooLow = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "temperature", value_real: 33.9 })
  })
  assert.equal(tooLow.status, 400)

  const maximum = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "temperature", value_real: 44 })
  })
  assert.equal(maximum.status, 201)
}))

test("signale une absence de selles de plus de 48 heures", () => withServer(async (baseUrl) => {
  const initial = await fetch(`${baseUrl}/api/alerts/stool`).then((response) => response.json())
  assert.equal(initial.overdue, true)
  assert.equal(initial.last_stool_at, null)
  assert.equal(initial.threshold_hours, 48)

  const oldStoolAt = new Date(Date.now() - 49 * 60 * 60 * 1000).toISOString()
  await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "diaper", started_at: oldStoolAt, metadata: { diaper_type: "stool" } })
  })
  const overdue = await fetch(`${baseUrl}/api/alerts/stool`).then((response) => response.json())
  assert.equal(overdue.overdue, true)
  assert.ok(overdue.hours_since >= 49)

  await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "diaper", metadata: { diaper_type: "mixed" } })
  })
  const current = await fetch(`${baseUrl}/api/alerts/stool`).then((response) => response.json())
  assert.equal(current.overdue, false)
  assert.ok(current.last_stool_at)
}))

test("conserve le profil du bébé et refuse une naissance future", () => withServer(async (baseUrl) => {
  const initial = await fetch(`${baseUrl}/api/settings`).then((response) => response.json())
  assert.equal(initial.accent_color, "orange")
  assert.equal(initial.baby_name, "")
  assert.equal(initial.birth_date, "")
  assert.equal(initial.baby_sex, "")
  assert.equal(initial.feeding_type, "breast")
  assert.equal(initial.language_preference, "system")

  const saved = await fetch(`${baseUrl}/api/settings/profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_name: "Lou", birth_date: "2025-12-03", baby_sex: "girl", feeding_type: "bottle", accent_color: "green" })
  }).then((response) => response.json())
  assert.equal(saved.baby_name, "Lou")
  assert.equal(saved.birth_date, "2025-12-03")
  assert.equal(saved.baby_sex, "girl")
  assert.equal(saved.feeding_type, "bottle")
  assert.equal(saved.accent_color, "green")
  assert.equal(saved.babies[0].accent_color, "green")

  const future = await fetch(`${baseUrl}/api/settings/profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_name: "Lou", birth_date: "2999-01-01", baby_sex: "girl" })
  })
  assert.equal(future.status, 400)

  const invalidSex = await fetch(`${baseUrl}/api/settings/profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_name: "Lou", birth_date: "2025-12-03", baby_sex: "unknown" })
  })
  assert.equal(invalidSex.status, 400)

  const invalidColor = await fetch(`${baseUrl}/api/settings/profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_name: "Lou", birth_date: "2025-12-03", baby_sex: "girl", accent_color: "teal" })
  })
  assert.equal(invalidColor.status, 400)
  assert.equal((await invalidColor.json()).code, "invalid_accent_color")

  const mixedFeeding = await fetch(`${baseUrl}/api/settings/profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_name: "Lou", birth_date: "2025-12-03", baby_sex: "girl", feeding_type: "mixed" })
  }).then((response) => response.json())
  assert.equal(mixedFeeding.feeding_type, "mixed")
  assert.equal(mixedFeeding.babies[0].feeding_type, "mixed")

  const invalidFeedingType = await fetch(`${baseUrl}/api/settings/profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_name: "Lou", birth_date: "2025-12-03", baby_sex: "girl", feeding_type: "formula" })
  })
  assert.equal(invalidFeedingType.status, 400)
  assert.equal((await invalidFeedingType.json()).code, "invalid_feeding_type")

  const language = await fetch(`${baseUrl}/api/settings/language`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ language: "en" })
  }).then((response) => response.json())
  assert.equal(language.language_preference, "en")

  const invalidLanguage = await fetch(`${baseUrl}/api/settings/language`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ language: "de" })
  })
  assert.equal(invalidLanguage.status, 400)
  assert.equal((await invalidLanguage.json()).code, "invalid_language_preference")
}))

test("réinitialise toute la base de données et restaure les paramètres par défaut", () => withServer(async (baseUrl) => {
  await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "temperature", value_real: 37.2 })
  })
  await fetch(`${baseUrl}/api/settings/profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_name: "Lou", birth_date: "2025-12-03", baby_sex: "girl" })
  })

  const reset = await fetch(`${baseUrl}/api/database`, { method: "DELETE" })
  assert.equal(reset.status, 204)

  assert.equal((await fetch(`${baseUrl}/api/events`)).status, 404)
  const settings = await fetch(`${baseUrl}/api/settings`).then((response) => response.json())
  const history = await fetch(`${baseUrl}/api/events`).then((response) => response.json())
  assert.equal(history.total, 0)
  assert.equal(settings.accent_color, "orange")
  assert.equal(settings.baby_name, "")
  assert.equal(settings.birth_date, "")
  assert.equal(settings.baby_sex, "")
  assert.equal(settings.feeding_type, "breast")
  assert.equal(settings.language_preference, "system")
  assert.equal(settings.babies.length, 1)
  assert.equal(settings.active_baby_id, settings.babies[0].id)
}))

test("isole les données par bébé et sélectionne le profil actif", () => withServer(async (baseUrl) => {
  await fetch(`${baseUrl}/api/settings/profile`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_name: "Lou", birth_date: "2025-12-03", baby_sex: "girl", accent_color: "green" })
  })
  await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "temperature", value_real: 37.1 })
  })

  const mila = await fetch(`${baseUrl}/api/babies`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_name: "Mila", birth_date: "2026-02-01", baby_sex: "girl", accent_color: "pink" })
  }).then((response) => response.json())
  assert.equal(mila.baby_name, "Mila")
  assert.equal(mila.accent_color, "pink")
  assert.equal(mila.babies.length, 2)
  assert.equal((await fetch(`${baseUrl}/api/events`).then((response) => response.json())).total, 0)

  await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "weight", value_real: 4.2 })
  })
  const louId = mila.babies.find((baby) => baby.name === "Lou").id
  const selectedLou = await fetch(`${baseUrl}/api/babies/active`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ baby_id: louId })
  }).then((response) => response.json())
  assert.equal(selectedLou.baby_name, "Lou")
  assert.equal(selectedLou.accent_color, "green")
  const louEvents = await fetch(`${baseUrl}/api/events`).then((response) => response.json())
  assert.equal(louEvents.total, 1)
  assert.equal(louEvents.events[0].type, "temperature")

  const afterDelete = await fetch(`${baseUrl}/api/babies/${louId}`, { method: "DELETE" }).then((response) => response.json())
  assert.equal(afterDelete.baby_name, "Mila")
  assert.equal(afterDelete.babies.length, 1)
  const milaEvents = await fetch(`${baseUrl}/api/events`).then((response) => response.json())
  assert.equal(milaEvents.total, 1)
  assert.equal(milaEvents.events[0].type, "weight")
  const deleteLast = await fetch(`${baseUrl}/api/babies/${afterDelete.active_baby_id}`, { method: "DELETE" })
  assert.equal(deleteLast.status, 409)
}))

test("enregistre les mesures de poids et de taille", () => withServer(async (baseUrl) => {
  const weight = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "weight", value_real: 3.55 })
  }).then((response) => response.json())
  assert.equal(weight.value_real, 3.55)

  const height = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "height", value_real: 50.1 })
  }).then((response) => response.json())
  assert.equal(height.value_real, 50.1)

  const invalidHeight = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "height", value_real: 201 })
  })
  assert.equal(invalidHeight.status, 400)

  const medicalHistory = await fetch(`${baseUrl}/api/events?type=height`).then((response) => response.json())
  assert.equal(medicalHistory.total, 1)
  assert.equal(medicalHistory.events[0].type, "height")
}))

test("enregistre un biberon instantané avec une quantité valide", () => withServer(async (baseUrl) => {
  const bottle = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "bottle", value_real: 120 })
  }).then((response) => response.json())

  assert.equal(bottle.type, "bottle")
  assert.equal(bottle.status, "completed")
  assert.equal(bottle.duration_seconds, null)
  assert.equal(bottle.value_real, 120)

  const invalid = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "bottle", value_real: 0 })
  })
  assert.equal(invalid.status, 400)
  assert.equal((await invalid.json()).code, "invalid_bottle_quantity")

  const timer = await fetch(`${baseUrl}/api/events/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "bottle" })
  })
  assert.equal(timer.status, 400)
  assert.equal((await timer.json()).code, "not_timer_event")
}))

test("réinitialise la checklist après chaque validation", () => withServer(async (baseUrl) => {
  const tooEarly = await fetch(`${baseUrl}/api/routines/daily/validate`, { method: "POST" })
  assert.equal(tooEarly.status, 409)

  for (const careType of ["eyes", "nose", "cord", "face"]) {
    const response = await fetch(`${baseUrl}/api/routines/daily/${careType}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ completed: true })
    })
    assert.equal(response.status, 200)
  }

  const validatedResponse = await fetch(`${baseUrl}/api/routines/daily/validate`, { method: "POST" })
  assert.equal(validatedResponse.status, 201)
  const validated = await validatedResponse.json()
  assert.equal(validated.type, "daily_care")
  assert.equal(validated.duration_seconds, null)
  assert.equal(validated.ended_at, null)

  const care = await fetch(`${baseUrl}/api/routines/daily`).then((response) => response.json())
  assert.equal(care.length, 4)
  assert.ok(care.every((item) => item.completed === 0))
  assert.ok(care.every((item) => item.completed_at === null))
  assert.ok(care.every((item) => item.validated_at === null))

  const duplicateResponse = await fetch(`${baseUrl}/api/routines/daily/validate`, { method: "POST" })
  assert.equal(duplicateResponse.status, 409)

  for (const careType of ["eyes", "nose", "cord", "face"]) {
    const response = await fetch(`${baseUrl}/api/routines/daily/${careType}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ completed: true })
    })
    assert.equal(response.status, 200)
  }
  const secondValidation = await fetch(`${baseUrl}/api/routines/daily/validate`, { method: "POST" })
  assert.equal(secondValidation.status, 201)
  const secondEvent = await secondValidation.json()
  assert.notEqual(secondEvent.id, validated.id)

  const logs = await fetch(`${baseUrl}/api/events?type=daily_care`).then((response) => response.json())
  assert.equal(logs.total, 2)
}))

for (const type of ["pump_left", "pump_right"]) {
  test(`enregistre et modifie le tire-lait ${type}`, () => withServer(async (baseUrl) => {
    const request = (path, method, body) => fetch(`${baseUrl}/api/events${path}`, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body)
    })
    const response = await request("", "POST", { type, value_real: 90 })
    assert.equal(response.status, 201)
    const event = await response.json()
    assert.equal(event.type, type)
    assert.equal(event.value_real, 90)
    assert.equal(event.status, "completed")
    assert.equal(event.duration_seconds, null)
    for (const value_real of [0, 1001, null, "90"]) {
      assert.equal((await request("", "POST", { type, value_real })).status, 400)
      assert.equal((await request(`/${event.id}`, "PATCH", { value_real })).status, 400)
    }
    const updated = await request(`/${event.id}`, "PATCH", { type: type === "pump_left" ? "pump_right" : "pump_left", value_real: 120 })
    assert.equal(updated.status, 200)
    assert.equal((await updated.json()).value_real, 120)
  }))
}

test("deux appareils conservent un contexte bébé indépendant", () => withServer(async (baseUrl) => {
  const headers = { Cookie: clients.get(baseUrl).cookie, "X-BabyCare-Request": "1", "Content-Type": "application/json" }
  const second = await fetch(`${baseUrl}/api/babies`, { method: "POST", body: JSON.stringify({ baby_name: "Second" }), headers }).then((r) => r.json())
  const secondId = second.active_baby_id
  const write = (id, notes) => globalThis.fetch(`${baseUrl}/api/events`, { method: "POST", headers: { ...headers, "X-Baby-Id": String(id) }, body: JSON.stringify({ type: "observation", notes }) })
  const firstEvent = await (await write(1, "Premier appareil")).json()
  const secondEvent = await (await write(secondId, "Deuxième appareil")).json()
  assert.equal(firstEvent.baby_id, 1)
  assert.equal(secondEvent.baby_id, secondId)
  const wrongContext = await globalThis.fetch(`${baseUrl}/api/events/${firstEvent.id}`, { method: "DELETE", headers: { ...headers, "X-Baby-Id": String(secondId) } })
  assert.equal(wrongContext.status, 404)
  const missingContext = await globalThis.fetch(`${baseUrl}/api/events`, { method: "POST", headers, body: JSON.stringify({ type: "observation" }) })
  assert.equal(missingContext.status, 400)
  const profile = await globalThis.fetch(`${baseUrl}/api/settings`, { headers: { ...headers, "X-Baby-Id": "1" } }).then((r) => r.json())
  assert.equal(profile.active_baby_id, 1)
}))

test("refuse les changements incohérents et normalise les dates", () => withServer(async (baseUrl) => {
  const created = await fetch(`${baseUrl}/api/events`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "observation" }) }).then((r) => r.json())
  for (const body of [
    { type: "temperature" }, { type: "weight" }, { type: "bottle" },
    { started_at: "not-a-date" }, { started_at: "2026-02-30T10:00:00Z" },
    { notes: {} }, { metadata: [] }, { value_real: "37" },
    { ended_at: "2020-01-01T00:00:00Z" }, { status: "running" }
  ]) {
    const response = await fetch(`${baseUrl}/api/events/${created.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    assert.equal(response.status, 400, JSON.stringify(body))
  }
  const valid = await fetch(`${baseUrl}/api/events/${created.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "temperature", value_real: 37, started_at: "2026-01-01T12:00:00+02:00" }) }).then((r) => r.json())
  assert.equal(valid.started_at, "2026-01-01T10:00:00.000Z")
  assert.equal(valid.value_real, 37)
  const invalidCreate = await fetch(`${baseUrl}/api/events`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "observation", started_at: "bad" }) })
  assert.equal(invalidCreate.status, 400)
  assert.equal((await fetch(`${baseUrl}/api/events?limit=1.5`)).status, 400)
}))

test("protège les données, les exports et les opérations administratives", () => withServer(async (baseUrl) => {
  for (const [route, method] of [["/api/auth/password", "PUT"], ["/api/settings", "GET"], ["/api/events", "GET"], ["/api/changes", "GET"], ["/api/export/xlsx", "GET"], ["/api/database", "DELETE"], ["/api/update", "POST"], ["/api/update/rollback", "POST"]]) {
    const response = await globalThis.fetch(`${baseUrl}${route}`, { method, headers: { "X-BabyCare-Request": "1" } })
    assert.equal(response.status, 401, route)
  }
  const cookie = clients.get(baseUrl).cookie
  const csrf = await globalThis.fetch(`${baseUrl}/api/database`, { method: "DELETE", headers: { Cookie: cookie } })
  assert.equal(csrf.status, 403)
  const wrongPassword = await globalThis.fetch(`${baseUrl}/api/auth/session`, { method: "POST", headers: { "Content-Type": "application/json", "X-BabyCare-Request": "1" }, body: JSON.stringify({ password: "wrong" }) })
  assert.equal(wrongPassword.status, 401)
  assert.equal((await globalThis.fetch(`${baseUrl}/api/health`)).status, 200)
  await globalThis.fetch(`${baseUrl}/api/auth/session`, { method: "DELETE", headers: { Cookie: cookie, "X-BabyCare-Request": "1" } })
  assert.equal((await globalThis.fetch(`${baseUrl}/api/settings`, { headers: { Cookie: cookie } })).status, 401)
}))

test("pagine plus de 250 mesures avec un ordre stable", () => withServer(async (baseUrl, db) => {
  const insert = db.prepare("INSERT INTO events (baby_id, type, status, started_at, value_real, created_at, updated_at) VALUES (1, 'weight', 'completed', ?, 4, ?, ?)")
  const date = "2026-01-01T00:00:00.000Z"
  db.transaction(() => { for (let i = 0; i < 301; i++) insert.run(date, date, date) })()
  const first = await fetch(`${baseUrl}/api/events?type=weight&limit=250`).then((r) => r.json())
  const second = await fetch(`${baseUrl}/api/events?type=weight&limit=250&offset=250`).then((r) => r.json())
  assert.equal(first.total, 301)
  assert.equal(second.events.length, 51)
  assert.equal(new Set([...first.events, ...second.events].map((event) => event.id)).size, 301)
}))

test("valide atomiquement une sélection de soins sans déclarer les autres effectués", () => withServer(async (baseUrl, db) => {
  const initial = db.prepare("SELECT COUNT(*) AS count FROM events").get().count
  for (const care_types of [[], ["unknown"], ["eyes", "eyes"], "eyes"]) {
    const response = await fetch(`${baseUrl}/api/routines/daily/validate`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ care_types })
    })
    assert.equal(response.status, 400)
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM events").get().count, initial)
  const response = await fetch(`${baseUrl}/api/routines/daily/validate`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ care_types: ["eyes", "face"] })
  })
  assert.equal(response.status, 201)
  const event = await response.json()
  assert.deepEqual(event.metadata.care_types, ["eyes", "face"])
  assert.equal(event.value_text, "2 / 4")
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM events").get().count, initial + 1)
  const stored = db.prepare("SELECT metadata FROM events WHERE id = ?").get(event.id)
  assert.deepEqual(JSON.parse(stored.metadata).care_types, ["eyes", "face"])
}))

test("journal: scoped replay, cross-device detection, restore and PDF",()=>withServer(async base=>{
  const headers={"Content-Type":"application/json","Idempotency-Key":"a".repeat(32),"X-BabyCare-Device":"a".repeat(32),"X-Caregiver":encodeURIComponent("Élodie")}
  const body=JSON.stringify({type:"bottle",value_real:120})
  const url=base+"/api/events"
  const first=await fetch(url,{method:"POST",headers,body}).then(r=>r.json())
  assert.equal(first.caregiver,"Élodie")
  const replay=await fetch(url,{method:"POST",headers,body}).then(r=>r.json())
  assert.equal(replay.id,first.id)
  const other={"Content-Type":"application/json","Idempotency-Key":"b".repeat(32),"X-BabyCare-Device":"b".repeat(32)}
  assert.equal((await fetch(url,{method:"POST",headers:other,body})).status,409)
  assert.equal((await fetch(url+"/"+first.id,{method:"DELETE",headers:{"If-Unmodified-Since-Event":"stale"}})).status,404)
  assert.equal((await fetch(url+"/"+first.id,{method:"DELETE"})).status,204)
  const [trash]=await fetch(base+"/api/journal/log?trash=1").then(r=>r.json())
  assert.equal(trash.event.id,first.id)
  const path=base+"/api/journal/log/"+trash.id+"/restore"
  assert.equal((await fetch(path,{method:"POST"})).status,204)
  assert.equal((await fetch(path,{method:"POST"})).status,409)
  assert.equal((await fetch(url).then(r=>r.json())).total,1)
  const pdf=await fetch(base+"/api/journal/report.pdf?days=30")
  assert.equal(pdf.status,200)
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),"%PDF-")
}))

test("device tokens are scoped, revocable and cannot stop a different timer",()=>withServer(async base=>{
  async function mint(control) {
    const result=await fetch(base+"/api/journal/keys",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"Test",control})})
    return (await result.json()).key
  }
  const read=await mint(false), write=await mint(true)
  const call=(key,path,body)=>globalThis.fetch(base+"/api/"+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","X-Baby-Id":"2"},body:JSON.stringify(body)})
  assert.equal((await call(read,"events")).status,401)
  assert.equal((await call("no","v1/summary")).status,401)
  assert.equal((await call(read,"v1/summary").then(r=>r.json())).baby_id,1)
  assert.equal((await call(read,"v1/sleep/start",{})).status,403)
  const result=await call(write,"v1/sleep/start",{night:true}).then(r=>r.json())
  assert.equal(result.sleeping,true)
  assert.equal(result.timer.sleep_kind,"night")
  const snapshot = await (await call(read,"v1/summary")).json()
  assert.deepEqual(snapshot.timer,result.timer)
  assert.equal(snapshot.can_control,false)
  assert.equal((await call(write,"v1/sleep/start",{})).status,409)
  assert.equal((await call(write,"v1/sleep/stop",{id:result.timer.id+1})).status,409)
  assert.equal((await call(write,"v1/sleep/stop",{id:result.timer.id}).then(r=>r.json())).sleeping,false)
  const list=await fetch(base+"/api/journal/keys").then(r=>r.json())
  assert.equal(list[0].digest,undefined)
  await fetch(base+"/api/journal/keys/"+list[0].id,{method:"DELETE"})
  assert.equal((await call(write,"v1/summary")).status,401)
}))

test("validates journal entries and completed sleep intervals",()=>withServer(async base=>{
  const post=payload=>fetch(base+"/api/events",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)})
  for(const payload of [{type:"medication",value_text:"sample"},{type:"food"},{type:"tooth",value_text:"10"},{type:"stock",value_text:"milk",value_real:-1},{type:"reminder",value_text:"note"}])assert.equal((await post(payload)).status,400)
  const nap=await post({type:"nap",started_at:"2020-03-01T22:00:00Z",ended_at:"2020-03-02T03:00:00Z",metadata:{sleep_kind:"night"}}).then(r=>r.json())
  assert.equal(nap.duration_seconds,18000)
  const rows=await fetch(base+"/api/journal/window").then(r=>r.json())
  assert.equal(rows.length,0)
  assert.equal((await post({type:"medication",value_text:"sample",metadata:{dose:"recorded"}})).status,201)
}))

test("stale profiles and repeat tooth submissions never create entries",()=>withServer(async base=>{
  const tooth=JSON.stringify({type:"tooth",value_text:"51"})
  const send=(headers={})=>fetch(base+"/api/events",{headers:{"Content-Type":"application/json",...headers},method:"POST",body:tooth})
  assert.equal((await send({"X-Profile-Stamp":"old"})).status,409)
  assert.equal((await send()).status,201)
  assert.equal((await send()).status,409)
  assert.equal((await fetch(base+"/api/journal/dashboard")).status,200)
  assert.equal((await fetch(base+"/api/journal/window").then(r=>r.json())).length,1)
}))

test("Mini settings, restricted writes, replay protection and revocation",()=>withServer(async base=>{
  const manage=(path="",method="GET",body)=>fetch(base+"/api/journal/keys"+path,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
  const mint=async mini=>(await (await manage("","POST",{name:"Mini",control:true,mini})).json()).key
  const generic=await mint(false),key=await mint(true)
  assert.match(key,/^bm_/)
  const call=(token,body,id="a".repeat(32))=>globalThis.fetch(base+"/api/v1/mini"+(body?"/events":""),{
    method:body?"POST":"GET",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","Idempotency-Key":id,
      "X-Baby-Id":"999","X-Mini-Board":"xiao-esp32c3","X-Mini-Version":"1.4.0"},body:JSON.stringify(body)})
  assert.equal((await call(generic,{ml:120})).status,403)
  assert.equal((await call(key)).status,200)
  const [mini,other]=await (await manage()).json()
  assert.equal(mini.board,"xiao-esp32c3")
  const config={fps:15,flip:true,animations:false,english:true,sensitivity:2}
  const path="/"+mini.id+"/mini"
  assert.equal((await manage("/"+other.id+"/mini","PUT",config)).status,404)
  assert.equal((await manage(path,"PUT",{...config,fps:90})).status,400)
  const settings=await (await manage(path,"PUT",config)).json()
  assert.ok(settings.revision)
  for(const entry of [{ml:0},{diaper:"invalid"},{ml:180,diaper:"mixed"},{type:"medication"}])
    assert.equal((await call(key,entry)).status,400)
  assert.equal((await call(key,{ml:180},"wrong")).status,400)
  assert.equal((await call(key,{ml:180})).status,201)
  assert.equal((await call(key,{ml:180})).status,200)
  assert.equal((await call(key,{ml:200})).status,409)
  for(const [i,diaper] of ["urine","stool","mixed"].entries())
    assert.equal((await call(key,{diaper},String(i).repeat(32))).status,201)
  const state=await (await call(key)).json()
  assert.equal(state.daily_milk,180)
  assert.equal(state.last_ml,180)
  assert.deepEqual(state.settings,settings)
  const timer=await globalThis.fetch(base+"/api/v1/sleep/start",{method:"POST",headers:{Authorization:"Bearer "+key}})
  assert.equal(timer.status,200)
  assert.equal((await (await call(key)).json()).sleep_id,(await timer.json()).timer.id)
  await manage("/"+mini.id,"DELETE")
  assert.equal((await call(key)).status,401)
}))

test("parent sign-in, enforced authorship, admin boundaries and session revocation",()=>withServer(async base=>{
  const account={name:"Zoé",password:"example-only-1234"}
  const json={"Content-Type":"application/json","X-BabyCare-Request":"1"}
  const create=(body)=>fetch(base+"/api/auth/parents",{method:"POST",headers:json,body:JSON.stringify(body)})
  assert.equal((await create({...account,password:"tiny"})).status,400)
  const result=await create(account)
  assert.equal(result.status,201)
  const {id}=await result.json()
  assert.equal((await create({...account,name:"ZOÉ"})).status,409)
  const login=password=>globalThis.fetch(base+"/api/auth/session",{method:"POST",headers:json,body:JSON.stringify({parent:"zoé",password})})
  assert.equal((await login("wrong-password")).status,401)
  const session=await login(account.password)
  assert.equal(session.status,200)
  const cookie=session.headers.get("set-cookie").split(";")[0]
  const call=(path,method="GET",body)=>globalThis.fetch(base+"/api/"+path,{method,headers:{...json,Cookie:cookie,"X-Caregiver":"other","X-Baby-Id":"1"},body:JSON.stringify(body)})
  assert.equal((await (await call("auth/session")).json()).parent.name,"Zoé")
  assert.equal((await call("settings")).status,200)
  const stamp=(await (await call("settings")).json()).profile_stamp
  const headers={...json,Cookie:cookie,"X-Baby-Id":"1","X-Profile-Stamp":stamp,"X-Display-Owner":"0"}
  const display=base+"/api/journal/display"
  assert.equal((await globalThis.fetch(display,{headers})).status,409)
  headers["X-Display-Owner"]=String(id)
  assert.equal((await globalThis.fetch(display,{headers,method:"PUT",body:JSON.stringify({revision:0,data:displayData})})).status,200)
  assert.deepEqual(await (await fetch(display,{headers:{"X-Profile-Stamp":stamp,"X-Display-Owner":"0"}})).json(),{revision:0,data:null})
  for(const [path,method] of [["maintenance","GET"],["maintenance/restore","POST"],["maintenance/backup","POST"],["database","DELETE"],["auth/password","PUT"],["auth/parents","GET"],["journal/keys","POST"],["journal/keys","GET"],["notifications/settings","GET"],["update","POST"],["babies/1","DELETE"]])
    assert.equal((await call(path,method)).status,403,path)
  const entry=await call("events","POST",{type:"bottle",value_real:120})
  assert.equal((await entry.json()).caregiver,"Zoé")
  assert.equal((await fetch(base+"/api/auth/parents/"+id,{method:"DELETE"})).status,204)
  assert.equal((await call("settings")).status,401)
  assert.equal((await login(account.password)).status,401)
}))

test("history scopes caregiver counts, unsigned entries and Excel to the selected baby", () => withServer(async base => {
  for (const [index, name] of ["Ana", "Anaïs", "", "Ana"].entries()) {
    const response = await fetch(base + "/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Caregiver": encodeURIComponent(name) },
      body: JSON.stringify({ type: "bottle", value_real: 110 + index * 10 })
    })
    assert.ok(response.ok)
  }
  const events = query => fetch(base + "/api/events?" + query).then(response => response.json())
  const page = await events("authors=1&caregiver=Ana&limit=1&type=bottle")
  assert.equal(page.total, 2)
  assert.equal(page.events.length, 1)
  assert.deepEqual(page.authors, [{ name: "Ana", count: 2 }, { name: "", count: 1 }, { name: "Anaïs", count: 1 }])
  assert.equal((await events("caregiver=")).total, 1)
  assert.equal((await events("search=Ana")).total, 3)
  assert.deepEqual((await events("authors=1&type=diaper")).authors, [])
  const response = await fetch(base + "/api/export/xlsx?locale=en&caregiver=Ana")
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
  const sheet = workbook.worksheets[0]
  assert.equal(sheet.rowCount, 3)
  assert.equal(sheet.getCell("I1").value, "Caregiver")
  assert.equal(sheet.getCell("I2").value, "Ana")
  assert.equal(sheet.getCell("I3").value, "Ana")
  const profile = await fetch(base + "/api/babies", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ baby_name: "Lou", feeding_type: "bottle" })
  })
  assert.ok(profile.ok)
  assert.deepEqual((await events("authors=1")).authors, [])
}))

test("sleep overlap is opt-in and delayed timer replay preserves the original interval", () =>
  withServer(async (base) => {
    const post = (key, body) =>
      fetch(base + "/api/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key.repeat(32),
          "X-Offline-Replay": "1"
        },
        body: JSON.stringify(body)
      })
    const start = new Date(2024, 0, 1, 23, 45).toISOString()
    const end = new Date(2024, 0, 2, 0, 15).toISOString()
    const interval = { started_at: start, ended_at: end, type: "nap" }
    assert.equal((await post("a", interval)).status, 201)
    assert.equal((await post("a", interval)).status, 200)
    const url = base + "/api/events?from=2024-01-02&to=2024-01-02"
    assert.equal((await fetch(url).then((r) => r.json())).total, 0)
    assert.equal((await fetch(url + "&sleep_overlap=1").then((r) => r.json())).total, 1)
    assert.equal((await post("b", { ...interval, type: "breast_left" })).status, 409)
    const feed = await post("c", {
      type: "breast_left",
      started_at: end,
      ended_at: new Date(+new Date(end) + 600000).toISOString()
    })
    assert.equal((await feed.json()).duration_seconds, 600)
  }))

test("offline routine replays once without clearing a newer checklist", () =>
  withServer(async (base) => {
    const date = "2024-02-02"
    const headers = {
      "Content-Type": "application/json",
      "Idempotency-Key": "d".repeat(32),
      "X-Offline-Replay": "1"
    }
    const replay = () =>
      fetch(base + "/api/routines/daily/validate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          date,
          started_at: "2024-02-02T10:00:00.000Z",
          care_types: ["eyes", "nose"],
          notes: "saved"
        })
      })
    const first = await replay().then((r) => r.json())
    assert.equal(first.started_at, "2024-02-02T10:00:00.000Z")
    assert.equal(first.notes, "saved")
    await fetch(base + "/api/routines/daily/eyes", {
      method: "PUT",
      headers,
      body: JSON.stringify({ date, completed: true })
    })
    assert.equal((await replay().then((r) => r.json())).id, first.id)
    const care = await fetch(base + "/api/routines/daily?date=" + date).then((r) => r.json())
    assert.ok(care.find((item) => item.care_type === "eyes").completed)
  }))

test("offline stop checks the original timer revision and profile", () =>
  withServer(async (base) => {
    const stamp = await fetch(base + "/api/settings")
      .then((r) => r.json())
      .then((s) => s.profile_stamp)
    const timer = await fetch(base + "/api/events/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"type":"nap"}'
    }).then((r) => r.json())
    const stop = (expected) =>
      fetch(base + "/api/events/" + timer.id + "/stop", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Profile-Stamp": stamp,
          "If-Unmodified-Since-Event": expected,
          "X-Offline-Stop": timer.started_at
        },
        body: "{}"
      })
    assert.equal((await stop("old")).status, 409)
    assert.equal((await stop(timer.updated_at).then((r) => r.json())).ended_at, timer.started_at)
    assert.equal((await stop(timer.updated_at)).status, 409)
  }))

test("cross-device duplicate remains blocked after a long outage until explicitly confirmed", () =>
  withServer(async (base, db) => {
    const send = (device, confirmed = false) =>
      fetch(base + "/api/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": device.repeat(32),
          "X-BabyCare-Device": device.repeat(32),
          "X-Offline-Replay": "1",
          "X-Confirm-Duplicate": confirmed ? "1" : "0"
        },
        body: JSON.stringify({ type: "bottle", value_real: 120, started_at: "2025-01-01T10:00:00.000Z" })
      })
    assert.equal((await send("a")).status, 201)
    db.prepare("UPDATE submissions SET submitted_at=?").run(Date.now() - 86400000)
    assert.equal((await send("b")).status, 409)
    assert.equal((await send("b", true)).status, 201)
    assert.equal((await send("b", true)).status, 200)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM events").get().n, 2)
  }))

test("medical reminders are scoped, reject stale changes and never create medication doses", () =>
  withServer(async (base) => {
    const post = (metadata) =>
      fetch(base + "/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "reminder", value_text: "Follow-up", metadata })
      })
    const due = "2028-04-03T08:30:00.000Z"
    for (const meta of [
      { medical_kind: "other" },
      { medical_kind: "appointment", medical_detail: ["invalid"] },
      { medical_kind: "vaccine", done: "maybe" }
    ]) {
      assert.equal((await post({ ...meta, due })).status, 400)
    }
    assert.equal(
      (await post({ medical_kind: "vaccine", due: "2099-01-01T10:00:00Z", vaccinated: "yes", done: "yes" }))
        .status,
      400
    )
    assert.equal(
      (await post({ medical_kind: "vaccine", due: "2020-01-01T10:00:00Z", vaccinated: "yes", done: "yes" }))
        .status,
      201
    )
    const created = await post({ medical_kind: "treatment", medical_detail: "Follow-up", due }).then((r) =>
      r.json()
    )
    const dashboard = () => fetch(base + "/api/journal/dashboard").then((r) => r.json())
    assert.equal((await dashboard()).reminders[0].id, created.id)
    const patch = (expected, done) =>
      fetch(base + "/api/events/" + created.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "If-Unmodified-Since-Event": expected },
        body: JSON.stringify({ metadata: { ...created.metadata, done } })
      })
    const closed = await patch(created.updated_at, "yes").then((r) => r.json())
    assert.equal((await patch(created.updated_at, "no")).status, 409)
    assert.equal((await dashboard()).reminders.length, 0)
    assert.equal((await fetch(base + "/api/events?type=medication").then((r) => r.json())).total, 0)
    assert.equal((await patch(closed.updated_at, "no")).status, 200)
    assert.equal((await dashboard()).reminders.length, 1)
    await fetch(base + "/api/babies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baby_name: "Other", feeding_type: "bottle" })
    })
    assert.equal((await dashboard()).reminders.length, 0)
  }))

const displayData = {
  order: ["breast", "bottle", "diaper", "sleep", "day", "next"], hidden: [], wide: ["day"],
  tiles: ["nap", "diaper"], visible: 2, favorites: "90, 120", night: true, start: "20:00", end: "06:00"
}

test("display sync validates shared fields, baby scope and optimistic revisions", () => withServer(async base => {
  const settings = await (await fetch(base+"/api/settings")).json()
  const headers = {"Content-Type":"application/json","X-Profile-Stamp":settings.profile_stamp,"X-Display-Owner":"0"}
  const url = base+"/api/journal/display"
  const put = (revision, patch={}) => fetch(url,{headers, method:"PUT",body:JSON.stringify({revision,data:{...displayData,...patch}})})
  assert.deepEqual(await (await fetch(url,{headers})).json(),{revision:0,data:null})
  for(const patch of [{offline:true},{wall:true},{name:"A"},{hidden:["bad"]},{start:"24:00"},{tiles:["nap","nap"]},{visible:-2}])
    assert.equal((await put(0,patch)).status,400)
  assert.equal((await put(0)).status,200)
  assert.equal((await put(0)).status,409)
  assert.equal((await put(1,{visible:4})).status,200)
  assert.equal((await put(1)).status,409)
  assert.deepEqual(await (await fetch(url,{headers})).json(),{revision:2,data:{...displayData,visible:4}})
  const other=await (await fetch(base+"/api/babies",{method:"POST",headers,body:JSON.stringify({baby_name:"Lou",feeding_type:"bottle"})})).json()
  assert.ok(other.active_baby_id>1)
  headers["X-Profile-Stamp"]="obsolete"
  assert.equal((await put(0)).status,409)
  headers["X-Profile-Stamp"]=other.profile_stamp
  assert.deepEqual(await (await fetch(url,{headers})).json(),{revision:0,data:null})
}))

test("maintenance snapshots require family confirmation and restore atomically",()=>withServer(async(base,db)=>{
  const url=base+"/api/maintenance"
  const post=(route,data={})=>fetch(url+"/"+route,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)})
  const status=async()=>await (await fetch(url)).json()
  const password="test-password-for-babycare"
  const add=()=>fetch(base+"/api/events",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({type:"bottle",value_real:120})})
  await add()
  assert.equal((await post("backup")).status,200)
  const {files,verified}=await status()
  assert.ok(verified)
  const name=files[0].name
  const body={name,password,confirm:"RESTORE"}
  await add()
  const count=()=>db.prepare("SELECT count(*) n FROM events").get().n
  assert.equal(count(),2)
  assert.equal((await post("restore",{...body,name:"../test.db"})).status,400)
  assert.equal((await post("restore",{...body,password:"wrong"})).status,403)
  assert.equal((await post("restore",{...body,confirm:""})).status,400)
  assert.equal(count(),2)
  db.exec("CREATE TRIGGER reject_restore BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'rollback'); END")
  assert.equal((await post("restore",body)).status,422)
  assert.equal(count(),2)
  db.exec("DROP TRIGGER reject_restore")
  assert.equal((await post("restore",body)).status,200)
  assert.equal(count(),1)
  assert.equal(db.prepare("SELECT count(*) n FROM journal_log").get().n,1)
  assert.equal(db.prepare("SELECT count(*) n FROM notification_actions").get().n,0)
  assert.equal((await status()).files.length,3)
  fs.writeFileSync(path.join(path.dirname(db.name),"backups",name),"bad")
  assert.equal((await post("restore",body)).status,422)
  assert.equal(count(),1)
  assert.deepEqual(Object.keys((await status()).errors[0]),["time","code"])
}))

test("combined event pages include active timers outside the filtered page",()=>withServer(async(base,db)=>{
  db.exec(`INSERT INTO events(baby_id,type,status,started_at,created_at,updated_at)
    VALUES(1,'nap','running','2026-02-01','2026-02-01','2026-02-01')`)
  const result=await (await fetch(base+"/api/events?running=1&type=bottle")).json()
  assert.equal(result.total,0)
  assert.equal(result.running[0].type,"nap")
  const empty=await (await fetch(base+"/api/events?offset=20")).json()
  assert.equal(empty.total,1)
  assert.equal(empty.running,undefined)
}))

test("stale devices cannot replace a different timer or discard edits when stopping",()=>withServer(async base=>{
  const post=(path,headers,body={})=>fetch(base+"/api/events/"+path,{
    method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)
  })
  const start=(id,type)=>post("start",{"X-Expected-Timer":String(id)},{type})
  const first=await (await start(0,"nap")).json()
  assert.ok(first.id)
  assert.equal((await start(0,"breast_left")).status,409)
  const next=await (await start(first.id,"breast_left")).json()
  assert.ok(next.id)
  assert.equal((await start(first.id,"nap")).status,409)
  const stop=updated=>post(next.id+"/stop",{"If-Unmodified-Since-Event":updated})
  assert.equal((await stop("stale")).status,409)
  assert.equal((await (await fetch(base+"/api/events/running")).json())[0].id,next.id)
  assert.equal((await stop(next.updated_at)).status,200)
}))
