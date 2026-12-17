import type { EventPayload } from "./types"

export interface Submission {
  id: string
  babyId: number
  stamp: string
  caregiver: string
  payload: EventPayload
  created: number
}

export function requestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")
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
