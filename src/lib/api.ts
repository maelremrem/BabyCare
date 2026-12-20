import { currentParent } from "@/lib/identity"
import { discard, enqueue, pending, requestId, type Submission } from "./outbox"
import { preferences } from "./preferences"
import { getDeviceId } from "./device"
import type { AccentColor, AppSettings, BabyEvent, BabySex, DailyCare, EventList, EventPayload, EventType, FeedingType, StoolAlert, UpdateStatus, VersionInfo } from "./types"
import type { LanguagePreference } from "@/lib/i18n"
import { demoApi } from "@/lib/demoApi"

export const isDemoMode = import.meta.env.VITE_DEMO_MODE === "true" || import.meta.env.MODE === "demo"

export class ApiError extends Error {
  code: string | null
  status: number

  constructor(message: string, status: number, code: string | null) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
  }
}

const BABY_STORAGE_KEY = "babycare-selected-baby"
let selectedBabyId: number | null = null
try {
  const stored = Number(window.localStorage.getItem(BABY_STORAGE_KEY))
  if (Number.isSafeInteger(stored) && stored > 0) selectedBabyId = stored
} catch { /* Storage is optional. */ }
let contextRevision = 0
let initialization: Promise<void> | null = null

let stamp = ""
function rememberBaby(id: number, profileStamp = "") {
  stamp = profileStamp
  try {
    sessionStorage.setItem("babycare-session",JSON.stringify({id,stamp,until:Date.now()+12*3600000}))
  } catch { /* No offline reload */ }
  if (selectedBabyId === id) return
  contextRevision += 1
  selectedBabyId = id
  try { window.localStorage.setItem(BABY_STORAGE_KEY, String(id)) } catch { /* Keep the selection in memory. */ }
}

async function rawRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", "X-BabyCare-Request": "1", "X-BabyCare-Device": getDeviceId(), ...init?.headers }
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    if (response.status === 401) window.dispatchEvent(new Event("babycare-auth-required"))
    throw new ApiError(body.error || "Unable to reach BabyCare.", response.status, body.code || null)
  }
  return response.status === 204 ? undefined as T : response.json()
}

async function initializeContext() {
  if (!initialization) initialization = rawRequest<AppSettings>("/api/settings", {
    headers: selectedBabyId ? { "X-Baby-Id": String(selectedBabyId) } : {}
  }).then((settings) => rememberBaby(settings.active_baby_id, settings.profile_stamp)).catch((error) => {
    initialization = null
    throw error
  })
  await initialization
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (/^\/api\/(version|update|database)([/?]|$)/.test(path)) return rawRequest<T>(path, init)
  await initializeContext()
  const revision = contextRevision
  const result = await rawRequest<T>(path, {
    ...init,
    headers: { "X-Baby-Id": String(selectedBabyId), "X-Caregiver": encodeURIComponent(preferences(selectedBabyId || 0).name), ...init?.headers }
  })
  if (revision !== contextRevision) throw new DOMException("The selected baby changed.", "AbortError")
  return result
}

async function settingsMutation(path: string, init: RequestInit) {
  const settings = await request<AppSettings>(path, init)
  rememberBaby(settings.active_baby_id, settings.profile_stamp)
  return settings
}

export function journal<T>(path: string, method = "GET", data?: unknown) {
  return request<T>("/api/journal/"+path, {method, body: JSON.stringify(data)})
}

function sendEntry(item: Submission) {
  return rawRequest<BabyEvent>("/api/events", {
    method:"POST", body:JSON.stringify(item.payload),
    headers:{ "X-Baby-Id":String(item.babyId), "Idempotency-Key":item.id, "X-Caregiver":encodeURIComponent(item.caregiver), "X-Profile-Stamp":item.stamp }
  })
}

async function addEntry(payload: EventPayload) {
  await initializeContext()
  const babyId = selectedBabyId!
  const revision = contextRevision
  const prefs = preferences(babyId)
  const created = Date.now()
  const item: Submission = { id:requestId(), babyId, stamp, caregiver:prefs.name, payload:{started_at:new Date(created).toISOString(), ...payload}, created }
  try {
    const event = await sendEntry(item)
    if (revision !== contextRevision) throw new DOMException("Profile changed", "AbortError")
    return event
  } catch (error) {
    if (currentParent || !(error instanceof TypeError) || !prefs.offline || !stamp || revision !== contextRevision ||
        !["bottle","diaper","observation","clothes_change","food","milestone","handover","pump_left","pump_right","nap"].includes(payload.type)) throw error
    await enqueue(item)
    const time = new Date(created).toISOString()
    return { id:-created, queued:item.id, status:"completed", started_at:time, created_at:time, updated_at:time, ended_at:null, duration_seconds:null, notes:null, metadata:null, value_real:null, value_text:null, ...item.payload } as BabyEvent
  }
}

let syncing = false
export async function flushPending(id: number, profileStamp: string) {
  if (currentParent || syncing || !profileStamp) return
  syncing = true
  try {
    for (const item of await pending(id,profileStamp)) {
      if (id !== selectedBabyId || profileStamp !== stamp) return
      await sendEntry(item)
      await discard(item.id)
    }
  } finally { syncing = false }
}

const serverApi = {
  events: (params = new URLSearchParams()) => request<EventList>(`/api/events?${params}`),
  running: () => request<BabyEvent[]>("/api/events/running"),
  stoolAlert: () => request<StoolAlert>("/api/alerts/stool"),
  createEvent: addEntry,
  startEvent: (type: EventType, metadata?: BabyEvent["metadata"]) => request<BabyEvent>("/api/events/start", {
    method: "POST", headers: { "Idempotency-Key": requestId() },
    body: JSON.stringify({ type, metadata })
  }),
  stopEvent: (id: number, notes?: string) => request<BabyEvent>(`/api/events/${id}/stop`, {
    method: "POST",
    body: JSON.stringify({ notes })
  }),
  updateEvent: (id: number, payload: Partial<BabyEvent>) => request<BabyEvent>(`/api/events/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload)
  }),
  deleteEvent: (id: number, expected?: string) => request<void>(`/api/events/${id}`, { method: "DELETE", headers: expected ? { "If-Unmodified-Since-Event": expected } : {} }),
  settings: async () => {
    const settings = await request<AppSettings>("/api/settings")
    rememberBaby(settings.active_baby_id, settings.profile_stamp)
    return settings
  },
  updateLanguage: (language: LanguagePreference) => request<AppSettings>("/api/settings/language", {
    method: "PUT",
    body: JSON.stringify({ language })
  }),
  updateProfile: (babyName: string, birthDate: string, babySex: BabySex, feedingType: FeedingType, accentColor: AccentColor) => request<AppSettings>("/api/settings/profile", {
    method: "PUT",
    body: JSON.stringify({ baby_name: babyName, birth_date: birthDate, baby_sex: babySex, feeding_type: feedingType, accent_color: accentColor })
  }),
  createBaby: (babyName: string, birthDate: string, babySex: BabySex, feedingType: FeedingType, accentColor: AccentColor) => settingsMutation("/api/babies", {
    method: "POST",
    body: JSON.stringify({ baby_name: babyName, birth_date: birthDate, baby_sex: babySex, feeding_type: feedingType, accent_color: accentColor })
  }),
  selectBaby: (babyId: number) => settingsMutation("/api/babies/active", {
    method: "PUT",
    body: JSON.stringify({ baby_id: babyId })
  }),
  deleteBaby: (babyId: number) => settingsMutation(`/api/babies/${babyId}`, { method: "DELETE" }),
  versionInfo: (refresh = false) => request<VersionInfo>(`/api/version${refresh ? "?refresh=true" : ""}`),
  updateStatus: () => request<UpdateStatus>("/api/update/status"),
  startUpdate: () => request<UpdateStatus>("/api/update", { method: "POST" }),
  rollbackUpdate: () => request<UpdateStatus>("/api/update/rollback", { method: "POST" }),
  resetDatabase: () => request<void>("/api/database", { method: "DELETE" }),
  dailyCare: () => request<DailyCare[]>("/api/routines/daily"),
  updateDailyCare: (careType: DailyCare["care_type"], completed: boolean) => request<DailyCare>(`/api/routines/daily/${careType}`, {
    method: "PUT",
    body: JSON.stringify({ completed })
  }),
  validateDailyCare: (careTypes?: DailyCare["care_type"][]) => request<BabyEvent>("/api/routines/daily/validate", { method: "POST", body: JSON.stringify(careTypes ? { care_types: careTypes } : {}) })
}

export const api = isDemoMode ? demoApi : serverApi

export function subscribeToServerChanges(onChange: () => void, onConnection?: (connected: boolean) => void) {
  if (isDemoMode || typeof EventSource === "undefined") return () => undefined
  const stream = new EventSource("/api/changes")
  let disconnectTimer: ReturnType<typeof window.setTimeout> | null = null
  const clearDisconnectTimer = () => {
    if (!disconnectTimer) return
    window.clearTimeout(disconnectTimer)
    disconnectTimer = null
  }
  const reconnect = () => { clearDisconnectTimer(); onConnection?.(true); onChange() }
  const disconnected = () => {
    clearDisconnectTimer()
    disconnectTimer = window.setTimeout(() => {
      disconnectTimer = null
      onConnection?.(false)
    }, 4_000)
  }
  const visible = () => { if (document.visibilityState === "visible") onChange() }
  stream.addEventListener("connected", reconnect)
  stream.addEventListener("change", onChange)
  stream.addEventListener("error", disconnected)
  window.addEventListener("online", reconnect)
  document.addEventListener("visibilitychange", visible)
  return () => {
    clearDisconnectTimer()
    stream.close()
    window.removeEventListener("online", reconnect)
    document.removeEventListener("visibilitychange", visible)
  }
}

export function changePassword(currentPassword: string, newPassword: string, removePassword = false) {
  return rawRequest<{ changed: boolean }>("/api/auth/password", {
    method: "PUT", body: JSON.stringify({ currentPassword, newPassword, removePassword })
  })
}

export function getPasswordStatus() {
  return rawRequest<{ enabled: boolean; authenticated: boolean }>("/api/auth/session")
}

export interface NotificationAction {
  id: number
  baby_name: string
  event_type: EventType
  action: 'created' | 'started' | 'stopped' | 'updated' | 'deleted'
  created_at: string
}
export interface WebhookSettings {
  filter?: import("../../server/notice-filter").NoticeFilter
  enabled: boolean
  provider: 'ntfy' | 'gotify' | 'json'
  url: string
  hasToken: boolean
  token?: string
}
export const notificationsApi = {
  list: (since: string) => isDemoMode ? Promise.resolve<NotificationAction[]>([]) : rawRequest<NotificationAction[]>(`/api/notifications?since=${encodeURIComponent(since)}`),
  settings: () => rawRequest<WebhookSettings>('/api/notifications/settings'),
  save: (settings: WebhookSettings) => rawRequest<WebhookSettings>('/api/notifications/settings', { method: 'PUT', body: JSON.stringify(settings) }),
  test: () => rawRequest('/api/notifications/test', { method: 'POST' })
}
