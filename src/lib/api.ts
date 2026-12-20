import { currentParent } from "@/lib/identity"
import { dateKey } from "./dates"
import { cacheTimer, discard, enqueue, offlineProfile, revise, pending, requestId, type Submission } from "./outbox"
import { preferences, type SharedDisplay } from "./preferences"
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

export interface DisplayRecord {revision:number;data:SharedDisplay|null}

export function displayRequest(id:number,profileStamp:string,owner:number,body?:DisplayRecord){
  return rawRequest<DisplayRecord>("/api/journal/display",{
    method:body?"PUT":"GET",headers:{"X-Baby-Id":String(id),"X-Profile-Stamp":profileStamp,"X-Display-Owner":String(owner)},
    body:JSON.stringify(body)
  })
}

export function journal<T>(path: string, method = "GET", data?: unknown) {
  return request<T>("/api/journal/"+path, {method, body: JSON.stringify(data)})
}

function sendEntry(item: Submission, replay = false, expectedTimer = 0) {
  const { payload, stop } = item
  const headers: Record<string, string> = {
    "X-Baby-Id": String(item.babyId),
    "Idempotency-Key": item.id,
    "X-Caregiver": encodeURIComponent(item.caregiver),
    "X-Profile-Stamp": item.stamp
  }
  if (replay) headers["X-Offline-Replay"] = "1"
  if (item.confirmed) headers["X-Confirm-Duplicate"] = "1"
  let path = "/api/events"
  let body: unknown = payload
  if (stop) {
    path += "/" + stop.id + "/stop"
    body = { notes: payload.notes }
    headers["If-Unmodified-Since-Event"] = stop.expected
    if (replay) {
      headers["X-Offline-Stop"] = payload.ended_at!
    }
  } else if (item.localTimer) {
    headers["X-Expected-Timer"] = String(expectedTimer)
    path += "/start"
    body = { type: payload.type, metadata: payload.metadata }
  } else if (payload.type === "daily_care" && payload.metadata?.care_types) {
    path = "/api/routines/daily/validate"
    body = {
      care_types: payload.metadata.care_types,
      date: dateKey(payload.started_at!),
      started_at: payload.started_at,
      notes: payload.notes
    }
  }
  return rawRequest<BabyEvent>(path, { method: "POST", body: JSON.stringify(body), headers })
}

async function addEntry(payload: EventPayload, localTimer = false, stop?: Submission["stop"], expectedTimer = 0) {
  await initializeContext()
  const babyId = selectedBabyId!
  const revision = contextRevision
  const prefs = preferences(babyId)
  const created = Date.now()
  const time = new Date(created).toISOString()
  const item: Submission = {
    id: requestId(),
    babyId,
    stamp,
    caregiver: prefs.name,
    localTimer,
    stop,
    payload: { ...payload, started_at: payload.started_at || time },
    created
  }
  try {
    const event = await sendEntry(item, false, expectedTimer)
    if (revision !== contextRevision) throw new DOMException("Profile changed", "AbortError")
    return event
  } catch (error) {
    const session = offlineProfile()
    if (
      currentParent ||
      !(error instanceof TypeError) ||
      !prefs.offline ||
      !stamp ||
      revision !== contextRevision ||
      session?.stamp !== stamp ||
      session.id !== babyId
    )
      throw error
    await enqueue(item)
    if (stop) cacheTimer(babyId, stamp)
    window.dispatchEvent(new Event("babycare-sync"))
    return {
      id: -created,
      queued: item.id,
      status: localTimer ? "running" : "completed",
      created_at: time,
      updated_at: time,
      ended_at: null,
      duration_seconds: null,
      notes: null,
      metadata: null,
      value_real: null,
      value_text: null,
      ...item.payload
    } as BabyEvent
  }
}

const syncing = new Set<string>()
export async function flushPending(id: number, profileStamp: string) {
  const key = id + ":" + profileStamp
  if (currentParent || syncing.has(key) || !profileStamp) return
  syncing.add(key)
  try {
    for (const item of await pending(id, profileStamp)) {
      if (currentParent || id !== selectedBabyId || profileStamp !== stamp) return
      if (item.localTimer || item.conflict) continue
      try {
        await sendEntry(item, true)
        await discard(item.id)
      } catch (error) {
        if (!(error instanceof ApiError) || ![400, 404, 409, 422].includes(error.status)) throw error
        await revise(item, { conflict: error.code || "invalid_payload" })
      }
    }
  } finally {
    syncing.delete(key)
  }
}

const serverApi = {
  events: async (params = new URLSearchParams(), signal?: AbortSignal) => {
    const page = await request<EventList>(`/api/events?${params}`, signal ? {signal} : undefined)
    if(page.running && selectedBabyId && !currentParent && preferences(selectedBabyId).offline) {
      cacheTimer(selectedBabyId,stamp,page.running[0])
    }
    return page
  },
  running: async () => {
    const timers=await request<BabyEvent[]>("/api/events/running")
    if(selectedBabyId && !currentParent && preferences(selectedBabyId).offline) {
      cacheTimer(selectedBabyId,stamp,timers[0])
    }
    return timers
  },
  stoolAlert: () => request<StoolAlert>("/api/alerts/stool"),
  createEvent: (payload: EventPayload) => addEntry(payload),
  startEvent: (type: EventType, metadata?: BabyEvent["metadata"], expectedTimer = 0) => addEntry({type,metadata},true,undefined,expectedTimer),
  stopEvent: (id: number, notes?: string, event?:BabyEvent) => event
    ? addEntry({type:event.type,started_at:event.started_at,ended_at:new Date().toISOString(),notes},false,{id,expected:event.updated_at})
    : request<BabyEvent>(`/api/events/${id}/stop`, {method:"POST",body:JSON.stringify({notes})}),
  updateEvent: (id: number, payload: Partial<BabyEvent>, expected?: string) => request<BabyEvent>(`/api/events/${id}`, {
    method: "PATCH",
    headers: expected ? { "If-Unmodified-Since-Event": expected } : {},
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
  validateDailyCare: (careTypes?: DailyCare["care_type"][]) => careTypes ? addEntry({type:"daily_care",metadata:{care_types:careTypes}}) : request<BabyEvent>("/api/routines/daily/validate", { method: "POST", body: JSON.stringify(careTypes ? { care_types: careTypes } : {}) })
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
    if (disconnectTimer !== null) return
    disconnectTimer = window.setTimeout(() => {
      disconnectTimer = null
      onConnection?.(false)
    }, 4_000)
  }
  const visible = () => { if (document.visibilityState === "visible") onChange() }
  const expired = () => {
    clearDisconnectTimer()
    stream.close()
    window.dispatchEvent(new Event("babycare-auth-required"))
  }
  stream.addEventListener("session-ended", expired)
  stream.addEventListener("connected", reconnect)
  stream.addEventListener("change", onChange)
  stream.addEventListener("error", disconnected)
  window.addEventListener("online", reconnect)
  document.addEventListener("visibilitychange", visible)
  return () => {
    clearDisconnectTimer()
    stream.removeEventListener("session-ended", expired)
    stream.removeEventListener("connected", reconnect)
    stream.removeEventListener("change", onChange)
    stream.removeEventListener("error", disconnected)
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

export interface MaintenanceStatus {
  files: {name:string;date:string;bytes:number}[]
  errors: {code:string;time:string}[]
  verified: string | null
}
export const maintenanceApi = {
  status: () => rawRequest<MaintenanceStatus>("/api/maintenance"),
  backup: () => rawRequest("/api/maintenance/backup",{method:"POST"}),
  restore: (name:string,password:string,confirm:string) => rawRequest("/api/maintenance/restore",{
    method:"POST",body:JSON.stringify({name,password,confirm})
  })
}
