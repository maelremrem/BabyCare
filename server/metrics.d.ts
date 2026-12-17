import type { BabyEvent } from "../src/lib/types"
export function midnight(date: Date, offset?: number): Date
export function sleepSpans(events: BabyEvent[], from: Date, until: Date, now: Date): [number, number][]
export function periodStats(
  events: BabyEvent[],
  from: Date,
  until: Date,
  now?: Date
): {
  volume: number
  bottles: number
  avgBottle: number | null
  interval: number | null
  diapers: number
  sleep: number
  longest: number
  wakes: number
  bedtime: number | null
  recorded: boolean
}
export function nextBottle(events: BabyEvent[], now?: Date): Date | null
export function inventory(
  events: BabyEvent[],
  kind: "milk" | "diapers",
  now?: Date
): { left: number; days: number | null; low: boolean } | null
