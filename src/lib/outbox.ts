import type { BabyEvent, EventPayload } from "./types"

export interface Submission {
  id: string
  babyId: number
  stamp: string
  caregiver: string
  payload: EventPayload
  created: number
  localTimer?: boolean
  stop?: { id: number; expected: string }
  conflict?: string
  confirmed?: boolean
}

export function requestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(
    ""
  )
}

function access<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("babycare-outbox", 1)
    open.onupgradeneeded = () => open.result.createObjectStore("events", { keyPath: "id" })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction("events", mode)
      const request = work(tx.objectStore("events"))
      tx.oncomplete = () => {
        db.close()
        resolve(request.result)
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}

export async function pending(id: number, stamp: string) {
  const all: Submission[] = await access("readonly", (s) => s.getAll())
  return all.filter((x) => x.babyId === id && x.stamp === stamp).sort((a, b) => a.created - b.created)
}
export async function enqueue(item: Submission) {
  await access("readwrite", (s) => s.add(item))
  window.dispatchEvent(new Event("babycare-queue"))
}
export async function discard(id: string) {
  await access("readwrite", (s) => s.delete(id))
  window.dispatchEvent(new Event("babycare-queue"))
}

export async function revise(item: Submission, changes: Partial<Submission>) {
  await access("readwrite", (store) => {
    const read = store.get(item.id)
    read.onsuccess = () => {
      const current: Submission | undefined = read.result
      if (
        current &&
        current.babyId === item.babyId &&
        current.stamp === item.stamp &&
        current.localTimer === item.localTimer &&
        current.conflict === item.conflict
      ) {
        store.put({ ...current, ...changes })
      }
    }
    return read
  })
  window.dispatchEvent(new Event("babycare-queue"))
}

export function offlineProfile() {
  try {
    const { id, stamp, until } = JSON.parse(sessionStorage.getItem("babycare-session") || "{}")
    if (stamp && until > Date.now() && String(id) === sessionStorage.getItem("babycare-trusted"))
      return { id: Number(id), stamp: String(stamp) }
  } catch {
    return null
  }
  return null
}

type TimerSnapshot = Pick<BabyEvent, "id" | "type" | "started_at" | "updated_at">
export function cacheTimer(id: number, stamp: string, timer?: TimerSnapshot) {
  try {
    if (timer) {
      const { id: timerId, type, started_at, updated_at } = timer
      sessionStorage.setItem(
        "babycare-timer",
        JSON.stringify({ id, stamp, timer: { id: timerId, type, started_at, updated_at } })
      )
    } else sessionStorage.removeItem("babycare-timer")
  } catch {
    /* Optional tab storage */
  }
}

export function cachedTimer(): TimerSnapshot | null {
  try {
    const session = offlineProfile()
    const saved = JSON.parse(sessionStorage.getItem("babycare-timer") || "null")
    if (session && saved?.id === session.id && saved.stamp === session.stamp) return saved.timer
  } catch {
    return null
  }
  return null
}
