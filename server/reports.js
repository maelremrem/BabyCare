import { createRequire } from "node:module"
import { EXPORT_MESSAGES, resolveExportLocale, sendApiError } from "./constants.js"
import { midnight, periodStats, inventory } from "./metrics.js"
import { readWindow } from "./integrations.js"

const require = createRequire(import.meta.url)

function makeReport(db, id, days, locale) {
  const now = new Date()
  const from = midnight(now, 1 - days)
  const all = readWindow(db, id, days, now)
  const rows = all.filter((e) => Date.parse(e.started_at) >= +from && Date.parse(e.started_at) <= +now)
  const baby = db.prepare("SELECT name,birth_date FROM babies WHERE id=?").get(id)
  const stats = periodStats(all, from, now, now)
  const fr = locale === "fr"
  const labels = EXPORT_MESSAGES[locale]
  const date = (d) => d.toLocaleDateString(fr ? "fr-FR" : "en-GB")
  const stamp = (e) =>
    new Date(e.started_at).toLocaleString(fr ? "fr-FR" : "en-GB", { dateStyle: "short", timeStyle: "short" })
  const units = { weight: "kg", height: "cm", temperature: "°C", bottle: "ml", pump_left: "ml", pump_right: "ml" }
  const lines = rows
    .filter((e) => !["stock", "reminder"].includes(e.type))
    .map((e) => {
      const meta = e.metadata || {}
      const detail = [
        meta.sleep_kind === "night" ? (fr ? "Nuit" : "Night") : "",
        e.value_text,
        e.value_real == null ? "" : e.value_real + " " + (units[e.type] || ""),
        meta.dose,
        meta.allergen,
        meta.reaction,
        labels.diaperTypes[meta.diaper_type],
        meta.vitamins?.map?.((v) => labels.vitamins[v] || v).join(", "),
        e.duration_seconds != null ? Math.round(e.duration_seconds / 60) + " min" : "",
        e.notes,
        e.caregiver
      ]
        .filter(Boolean)
        .join(" · ")
      return stamp(e) + "   " + labels.eventLabels[e.type] + "   " + detail
    })
  const summary = [
    date(from) + " – " + date(now),
    (fr ? "Biberons" : "Bottles") + "   " + stats.bottles + " · " + stats.volume + " ml",
    (fr ? "Couches" : "Diapers") + "   " + stats.diapers,
    (fr ? "Sommeil" : "Sleep") +
      "   " +
      Math.floor(stats.sleep / 3600) +
      " h " +
      Math.floor((stats.sleep / 60) % 60) +
      " min"
  ]
  return { all, baby, summary, lines }
}

async function sendTicket(text) {
  text = text.replace(/\p{Cc}/gu, (c) => (c === "\n" ? c : " ")).slice(0, 2000)
  const result = await fetch(new URL("/api/v1/jobs/text", process.env.PAPERCTRL_URL), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": process.env.PAPERCTRL_KEY || "" },
    body: JSON.stringify({ text, feed: true }),
    signal: AbortSignal.timeout(6000),
    redirect: "error"
  })
  await result.body?.cancel()
  if (!result.ok) throw new Error()
}

function checkStock(db, id) {
  const events = readWindow(db, id, 8)
  const alert = []
  for (const kind of ["diapers", "milk"]) {
    const status = inventory(events, kind)
    const key = "low_stock_" + id + "_" + kind
    if (!status?.low) {
      db.prepare("DELETE FROM app_settings WHERE key=?").run(key)
    } else if (
      db
        .prepare("INSERT OR IGNORE INTO app_settings(key,value,updated_at) VALUES (?,'1',CURRENT_TIMESTAMP)")
        .run(key).changes
    ) {
      alert.push({ key, line: (kind === "milk" ? "Lait (ml)" : "Couches") + " · " + status.left })
    }
  }
  if (!alert.length) return
  const name = db.prepare("SELECT name FROM babies WHERE id=?").get(id)?.name || ""
  sendTicket(["BABYCARE", name, "Stock faible", ...alert.map((item) => item.line)].join("\n")).catch(() => {
    for (const { key } of alert) if (db.open) db.prepare("DELETE FROM app_settings WHERE key=?").run(key)
    console.warn("PAPER//CTRL stock ticket failed")
  })
}

export function registerReports(app, db) {
  if (process.env.PAPERCTRL_URL && process.env.PAPERCTRL_LOW_STOCK === "1") {
    app.use("/api/events", (req, res, next) => {
      const id = req.babyId
      if (req.method !== "GET")
        res.on("finish", () => {
          if (db.open && res.statusCode < 300) checkStock(db, id)
        })
      next()
    })
  }
  app.get("/api/journal/report.pdf", async (req, res) => {
    const days = Number(req.query.days || 7)
    if (![7, 30, 90].includes(days)) return sendApiError(res, 400, "invalid_payload")
    const locale = resolveExportLocale(req.query.locale)
    const { default: PDFDocument } = await import("pdfkit")
    const { baby, summary, lines } = makeReport(db, req.babyId, days, locale)
    const doc = new PDFDocument({ size: "A4", margin: 48 })
    doc.registerFont("regular", require.resolve("@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff"))
    doc.registerFont("bold", require.resolve("@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff"))
    res.attachment("BabyCare-" + days + "d.pdf")
    doc.on("error", () => res.destroy())
    doc.pipe(res)
    doc
      .fillColor("#bb500e")
      .font("bold")
      .fontSize(13)
      .text(locale === "fr" ? "BabyCare     /     Relevé familial" : "BabyCare     /     Family report")
    doc.fontSize(22).fillColor("#152333").text([baby.name, baby.birth_date].filter(Boolean).join("   ·   "))
    doc.font("regular").fontSize(12).text(summary.join("\n"), { lineGap: 3 }).moveDown()
    doc
      .font("bold")
      .text(locale === "fr" ? "Journal des observations" : "Recorded observations")
      .moveDown(0.6)
    doc.font("regular").fontSize(10)
    for (const line of lines) doc.text(line, { paragraphGap: 6 })
    doc.end()
  })
  app.post("/api/journal/print", async (req, res) => {
    const kind = req.body?.kind
    if (!["day", "week", "handover", "stock"].includes(kind)) return sendApiError(res, 400, "invalid_payload")
    if (!process.env.PAPERCTRL_URL) return res.status(503).json({ error: "PAPERCTRL_URL missing" })
    const locale = resolveExportLocale(req.body.locale)
    const { baby, summary, lines, all } = makeReport(
      db,
      req.babyId,
      kind === "stock" ? 8 : kind === "week" ? 7 : kind === "handover" ? 2 : 1,
      locale
    )
    const stock = ["milk", "diapers"].map((item, i) => {
      const status = inventory(all, item)
      return (
        (locale === "fr" ? ["Lait (ml)", "Couches"] : ["Milk (ml)", "Diapers"])[i] +
        " " +
        (status?.left ?? "-") +
        (status?.low ? " !" : "")
      )
    })
    const body = kind === "stock" ? stock : kind === "handover" ? lines.slice(0, 12) : summary
    const text = ["BABYCARE", baby.name, ...body].join("\n")
    try {
      await sendTicket(text)
      res.status(202).json({ accepted: true })
    } catch {
      res.status(502).json({ error: "PAPER//CTRL unavailable" })
    }
  })
}
