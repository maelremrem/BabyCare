import { expect, test } from "vitest"
import { defaults, inNightMode, preferences, sharedDisplay } from "./preferences"
import { reconcile } from "@/hooks/useDisplaySync"

test("legacy shortcuts survive migration and device settings stay private", () => {
  localStorage.setItem("babycare.action-tile-order.v1", '["nap","nap","diaper"]')
  const prefs = preferences(801)
  localStorage.removeItem("babycare.action-tile-order.v1")
  expect(prefs.tiles).toEqual(["nap", "diaper"])
  expect(Object.keys(sharedDisplay(prefs)).sort()).toEqual([
    "end",
    "favorites",
    "hidden",
    "night",
    "order",
    "start",
    "tiles",
    "visible",
    "wide"
  ])
})

test("night hours span midnight and local override expires", () => {
  const prefs = { ...defaults, night: true }
  const morning = new Date(2026, 1, 1, 7)
  expect(inNightMode(prefs, new Date(2026, 1, 1, 21))).toBe(true)
  expect(inNightMode(prefs, new Date(2026, 1, 1, 0))).toBe(true)
  expect(inNightMode(prefs, morning)).toBe(false)
  expect(inNightMode({ ...prefs, end: prefs.start }, new Date(2026, 1, 1, 22))).toBe(false)
  const manual = { ...prefs, nightOverride: { enabled: true, until: +morning + 3600000 } }
  expect(inNightMode(manual, morning)).toBe(true)
  expect(inNightMode(manual, new Date(2026, 1, 1, 8))).toBe(false)
})

test("simultaneous edits and first pairing never silently overwrite another device", () => {
  const data = sharedDisplay(defaults)
  const local = { ...defaults, sync: { revision: 1, stamp: "x", baseline: JSON.stringify(data) } }
  const remote = { revision: 2, data: { ...data, visible: 4 } }
  expect(reconcile(defaults, remote)).toBe("conflict")
  expect(reconcile(local, remote)).toBe("download")
  expect(reconcile({ ...local, visible: 2 }, remote)).toBe("conflict")
  expect(reconcile({ ...local, visible: 4 }, remote)).toBe("same")
  expect(reconcile({ ...local, visible: 2 }, { revision: 1, data })).toBe("upload")
})
