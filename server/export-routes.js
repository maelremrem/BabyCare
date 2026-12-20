import ExcelJS from "exceljs"
import { EXPORT_LOCALE_TAGS, EXPORT_MESSAGES, localDate, resolveExportLocale } from "./constants.js"
import { activeBabyId, parseEvent, eventFilters } from "./repository.js"

function formatDuration(seconds) {
  if (seconds == null) return ""
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remaining = seconds % 60
  return hours > 0
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`
}

function displayType(type, locale) {
  return EXPORT_MESSAGES[locale].eventLabels[type] || type
}

function displayDetail(metadata, locale) {
  if (metadata?.dose || metadata?.allergen || metadata?.reaction || metadata?.due || metadata?.sleep_kind)
    return [metadata.dose, metadata.allergen, metadata.reaction, metadata.due, metadata.sleep_kind]
      .filter(Boolean)
      .join(" · ")
  if (metadata?.diaper_type)
    return EXPORT_MESSAGES[locale].diaperTypes[metadata.diaper_type] || metadata.diaper_type
  if (metadata?.amount) return EXPORT_MESSAGES[locale].regurgitationAmounts[metadata.amount] || metadata.amount
  if (Array.isArray(metadata?.locations)) {
    return metadata.locations
      .map((location) => EXPORT_MESSAGES[locale].irritationLocations[location] || location)
      .join(", ")
  }
  if (metadata?.location)
    return EXPORT_MESSAGES[locale].irritationLocations[metadata.location] || metadata.location
  if (Array.isArray(metadata?.vitamins)) {
    return metadata.vitamins.map((vitamin) => EXPORT_MESSAGES[locale].vitamins[vitamin] || vitamin).join(", ")
  }
  if (metadata?.vitamin) return EXPORT_MESSAGES[locale].vitamins[metadata.vitamin] || metadata.vitamin
  return ""
}

export function registerExportRoutes(app, db) {
  app.get("/api/export/xlsx", async (request, response, next) => {
    try {
      const locale = resolveExportLocale(request.query.locale)
      const localeTag = EXPORT_LOCALE_TAGS[locale]
      const exportMessages = EXPORT_MESSAGES[locale]
      const { where, params } = eventFilters(request.query, activeBabyId(request))
      const rows = db
        .prepare(`SELECT * FROM events ${where} ORDER BY datetime(started_at) DESC, id DESC`)
        .all(params)
        .map(parseEvent)
      const workbook = new ExcelJS.Workbook()
      workbook.creator = "BabyCare"
      const sheet = workbook.addWorksheet(exportMessages.sheetName, { views: [{ state: "frozen", ySplit: 1 }] })
      sheet.columns = [
        { header: exportMessages.columns.date, key: "date", width: 14 },
        { header: exportMessages.columns.start, key: "start", width: 14 },
        { header: exportMessages.columns.end, key: "end", width: 14 },
        { header: exportMessages.columns.duration, key: "duration", width: 12 },
        { header: exportMessages.columns.type, key: "type", width: 20 },
        { header: exportMessages.columns.value, key: "value", width: 14 },
        { header: exportMessages.columns.detail, key: "detail", width: 20 },
        { header: exportMessages.columns.notes, key: "notes", width: 42 },
        { header: exportMessages.columns.caregiver, key: "caregiver", width: 24 }
      ]
      rows.forEach((event) => {
        const start = new Date(event.started_at)
        const end = event.ended_at ? new Date(event.ended_at) : null
        sheet.addRow({
          date: start.toLocaleDateString(localeTag),
          start: start.toLocaleTimeString(localeTag, { hour: "2-digit", minute: "2-digit" }),
          end: end?.toLocaleTimeString(localeTag, { hour: "2-digit", minute: "2-digit" }) || "",
          duration: formatDuration(event.duration_seconds),
          type: displayType(event.type, locale),
          value:
            event.type === "temperature" && event.value_real != null
              ? `${event.value_real.toFixed(1)} °C`
              : event.type === "weight" && event.value_real != null
                ? `${event.value_real.toFixed(3)} kg`
                : event.type === "height" && event.value_real != null
                  ? `${event.value_real.toFixed(1)} cm`
                  : ["bottle", "pump_left", "pump_right"].includes(event.type) && event.value_real != null
                    ? `${event.value_real.toFixed(0)} ml`
                    : (event.value_real ?? event.value_text ?? ""),
          detail: [
            displayDetail(event.metadata, locale),
            event.type === "stock" ? event.value_text : null
          ]
            .filter(Boolean)
            .join(" · "),
          notes: event.notes || "",
          caregiver: event.caregiver || ""
        })
      })
      sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }
      sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFF7A00" } }
      sheet.autoFilter = { from: "A1", to: "I1" }

      const suffix =
        request.query.from && request.query.to ? `${request.query.from}_${request.query.to}` : localDate()
      response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      response.setHeader("Content-Disposition", `attachment; filename=BabyCare_${suffix}.xlsx`)
      await workbook.xlsx.write(response)
      response.end()
    } catch (error) {
      next(error)
    }
  })
}
