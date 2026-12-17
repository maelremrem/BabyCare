import {
  ACCENT_COLORS,
  BABY_SEXES,
  FEEDING_TYPES,
  LANGUAGE_PREFERENCES,
  nowIso,
  localDate,
  sendApiError
} from "./constants.js"
import { readSettings, saveSetting, activeBabyId, isValidDateOnly } from "./repository.js"

export function registerProfileRoutes(app, db) {
  app.get("/api/settings", (request, response) => {
    response.json(readSettings(db, request.babyId))
  })

  app.put("/api/settings/language", (request, response) => {
    const { language } = request.body
    if (!LANGUAGE_PREFERENCES.has(language)) {
      return sendApiError(response, 400, "invalid_language_preference")
    }
    saveSetting(db, "language_preference", language)
    response.json(readSettings(db, request.babyId))
  })

  app.put("/api/settings/profile", (request, response) => {
    const {
      baby_name: babyName,
      birth_date: birthDate,
      baby_sex: babySex,
      feeding_type: requestedFeedingType,
      accent_color: accentColor = "orange"
    } = request.body
    const feedingType = requestedFeedingType ?? readSettings(db, request.babyId).feeding_type
    if (typeof babyName !== "string" || babyName.trim().length > 80) {
      return sendApiError(response, 400, "baby_name_too_long")
    }
    if (typeof birthDate !== "string" || (birthDate && (!isValidDateOnly(birthDate) || birthDate > localDate()))) {
      return sendApiError(response, 400, "invalid_birth_date")
    }
    if (typeof babySex !== "string" || !BABY_SEXES.has(babySex)) {
      return sendApiError(response, 400, "invalid_baby_sex")
    }
    if (!FEEDING_TYPES.has(feedingType)) {
      return sendApiError(response, 400, "invalid_feeding_type")
    }
    if (!ACCENT_COLORS.has(accentColor)) {
      return sendApiError(response, 400, "invalid_accent_color")
    }

    const storedFeedingType = feedingType === "mixed" ? "breast" : feedingType
    const bottleEnabled = feedingType === "breast" ? 0 : 1
    db.prepare(
      `
      UPDATE babies SET name = ?, birth_date = ?, sex = ?, feeding_type = ?, bottle_enabled = ?, accent_color = ?, updated_at = ? WHERE id = ?
    `
    ).run(
      babyName.trim(),
      birthDate,
      babySex,
      storedFeedingType,
      bottleEnabled,
      accentColor,
      nowIso(),
      activeBabyId(request)
    )
    response.json(readSettings(db, request.babyId))
  })

  app.post("/api/babies", (request, response) => {
    const {
      baby_name: babyName,
      birth_date: birthDate = "",
      baby_sex: babySex = "",
      feeding_type: feedingType = "breast",
      accent_color: accentColor = "orange"
    } = request.body
    if (typeof babyName !== "string" || !babyName.trim() || babyName.trim().length > 80) {
      return sendApiError(response, 400, "baby_name_too_long")
    }
    if (typeof birthDate !== "string" || (birthDate && (!isValidDateOnly(birthDate) || birthDate > localDate()))) {
      return sendApiError(response, 400, "invalid_birth_date")
    }
    if (typeof babySex !== "string" || !BABY_SEXES.has(babySex)) {
      return sendApiError(response, 400, "invalid_baby_sex")
    }
    if (!FEEDING_TYPES.has(feedingType)) {
      return sendApiError(response, 400, "invalid_feeding_type")
    }
    if (!ACCENT_COLORS.has(accentColor)) {
      return sendApiError(response, 400, "invalid_accent_color")
    }
    const timestamp = nowIso()
    const storedFeedingType = feedingType === "mixed" ? "breast" : feedingType
    const bottleEnabled = feedingType === "breast" ? 0 : 1
    const result = db
      .prepare(
        `
      INSERT INTO babies (name, birth_date, sex, feeding_type, bottle_enabled, accent_color, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `
      )
      .run(
        babyName.trim(),
        birthDate,
        babySex,
        storedFeedingType,
        bottleEnabled,
        accentColor,
        timestamp,
        timestamp
      )
    response.status(201).json(readSettings(db, Number(result.lastInsertRowid)))
  })

  app.put("/api/babies/active", (request, response) => {
    const babyId = Number(request.body.baby_id)
    if (!Number.isInteger(babyId) || !db.prepare("SELECT 1 FROM babies WHERE id = ?").get(babyId)) {
      return sendApiError(response, 404, "baby_not_found")
    }
    response.json(readSettings(db, babyId))
  })

  app.delete("/api/babies/:id", (request, response) => {
    const babyId = Number(request.params.id)
    if (!db.prepare("SELECT 1 FROM babies WHERE id = ?").get(babyId)) {
      return sendApiError(response, 404, "baby_not_found")
    }
    if (db.prepare("SELECT COUNT(*) AS count FROM babies").get().count <= 1) {
      return sendApiError(response, 409, "cannot_delete_last_baby")
    }
    const remove = db.transaction(() => {
      db.prepare("DELETE FROM babies WHERE id = ?").run(babyId)
      db.prepare("DELETE FROM notification_actions WHERE baby_id=?").run(babyId)
      db.prepare("DELETE FROM app_settings WHERE key IN (?,?)").run(
        "low_stock_" + babyId + "_milk",
        "low_stock_" + babyId + "_diapers"
      )
    })
    remove()
    response.json(readSettings(db, request.babyId))
  })
}
