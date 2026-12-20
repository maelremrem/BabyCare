import { currentParent } from "@/lib/identity"
import { useEffect, useState } from "react"
import {
  Activity,
  BookOpen,
  Settings2,
  History,
  Check,
  Pill,
  Utensils,
  MessageSquare,
  Smile,
  Star,
  Moon,
  Package,
  Bell
} from "lucide-react"
import { toast } from "sonner"
import { api, isDemoMode, journal } from "@/lib/api"
import { fetchAllEvents } from "@/lib/eventPages"
import { useI18n } from "@/lib/i18n"
import { usePreferences } from "@/lib/preferences"
import { Button } from "@/components/ui/button"
import { EventRow } from "@/components/EventRow"
import {useClock} from "@/hooks/useClock"
import { Trends } from "@/components/Trends"
import { FamilyEntry } from "@/components/FamilyEntry"
import { Household, Logbook } from "@/components/Household"
import { ContentLoading } from "@/components/ContentLoading"
import type { AppSettings, BabyEvent } from "@/lib/types"

import type { DisplaySync } from "@/hooks/useDisplaySync"

interface Props {
  displaySync?: DisplaySync
  settings: AppSettings
  connected: boolean
  refreshKey: number
  onChanged: () => Promise<void>
  onEdit: (event: BabyEvent) => void
}

const kinds = {
  handover: MessageSquare,
  nap: Moon,
  medication: Pill,
  food: Utensils,
  tooth: Smile,
  milestone: Star,
  stock: Package,
  reminder: Bell
}

export default function FamilyPage({ displaySync, settings, connected, refreshKey, onChanged, onEdit }: Props) {
  const { locale, t } = useI18n()
  const fr = locale === "fr"
  const id = settings.active_baby_id
  const [prefs] = usePreferences(id)
  const [tab, setTab] = useState("book")
  const [type, setType] = useState<keyof typeof kinds>("handover")
  const [events, setEvents] = useState<BabyEvent[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  const now=useClock(30000, events)
  const [count, setCount] = useState(15)
  const receipt = "babycare.read." + id + "." + (currentParent ? "parent-"+currentParent.id : prefs.name)
  const [since, setSince] = useState(0)
  useEffect(() => {
    try {
      setSince(Number(localStorage.getItem(receipt)) || 0)
    } catch {
      setSince(0)
    }
  }, [receipt])
  useEffect(() => {
    let active = true
    const load = isDemoMode ? fetchAllEvents(new URLSearchParams()) : journal<BabyEvent[]>("window")
    load
      .then((rows) => {
        if (active) {
          setEvents(rows)
          setError(false)

        }
      })
      .catch(() => {
        if (active) setError(true)
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [id, refreshKey])
  const sections = [
    { id: "book", label: fr ? "Journal" : "Journal", icon: BookOpen },
    { id: "trends", label: fr ? "Tendances" : "Trends", icon: Activity },
    ...(isDemoMode ? [] : [{ id: "log", label: fr ? "Corbeille" : "Trash", icon: History }]),
    { id: "prefs", label: fr ? "Réglages" : "Settings", icon: Settings2 }
  ]
  const rows =
    type === "handover"
      ? events
          .filter((e) => Date.parse(e.updated_at) > (since || +now - 86400000))
          .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
      : events.filter((e) => e.type === type && (type !== "reminder" || e.metadata?.done !== "yes"))
  const title =
    type === "handover"
      ? since
        ? (fr ? "Depuis le " : "Since ") + new Date(since).toLocaleString(locale)
        : fr
          ? "Dernières 24 h"
          : "Last 24h"
      : t.eventLabels[type]
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="truncate text-xl font-semibold">{settings.baby_name || (fr ? "Famille" : "Family")}</h2>
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className={"size-2 rounded-full " + (connected ? "bg-emerald-500" : "bg-amber-500")} />
          {isDemoMode ? "Demo" : connected ? (fr ? "Connecté" : "Connected") : fr ? "Hors ligne" : "Offline"}
        </span>
      </div>
      <div className={"grid gap-1 rounded-xl bg-muted p-1 " + (isDemoMode ? "grid-cols-3" : "grid-cols-4")}>
        {sections.map((s) => (
          <Button
            key={s.id}
            aria-pressed={tab === s.id}
            className="h-14 min-w-0 flex-col gap-1 px-0 text-[11px] sm:flex-row sm:text-sm"
            variant={tab === s.id ? "default" : "ghost"}
            onClick={() => setTab(s.id)}
          >
            <s.icon />
            {s.label}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-amber-500">
          {t.ux.refreshError}
        </p>
      )}
      {tab === "prefs" ? (
        <Household displaySync={displaySync} babyId={id} refreshKey={refreshKey} />
      ) : tab === "log" ? (
        <Logbook refreshKey={refreshKey} onChanged={onChanged} />
      ) : busy ? (
        <ContentLoading label={t.loading.appText} />
      ) : tab === "trends" ? (
        <Trends babyId={id} events={events} now={now} />
      ) : (
        <>
          <div className="grid grid-cols-4 gap-1.5 lg:grid-cols-8">
            {(Object.keys(kinds) as Array<keyof typeof kinds>).map((key) => {
              const Icon = kinds[key]
              return (
                <button
                  key={key}
                  className={
                    "flex min-h-16 flex-col items-center justify-center gap-2 min-w-0 break-words rounded-xl border p-0.5 text-[clamp(0.55rem,2.7vw,0.75rem)] font-medium sm:text-sm " +
                    (key === type ? "border-primary bg-primary/10 text-primary" : "bg-card")
                  }
                  aria-pressed={type === key}
                  onClick={() => {
                    setType(key)
                    setCount(15)
                  }}
                >
                  <Icon className="size-5" />
                  {key === "nap" ? t.ux.sleep : key === "handover" && fr ? "Relais" : t.eventLabels[key]}
                </button>
              )
            })}
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <FamilyEntry key={type} type={type} events={events} onEdit={onEdit} onChanged={onChanged} />
            <section className="min-w-0 rounded-2xl border bg-card p-3">
              <h3 className="px-2 py-2 text-sm font-semibold">
                {title} · {rows.length}
              </h3>
              {type === "handover" && (
                <div className="flex flex-wrap items-center gap-2 p-1">
                  <Button
                    disabled={!rows.length || error}
                    variant="outline"
                    onClick={() => {
                      const last = Math.max(...rows.map((e) => Date.parse(e.updated_at)))
                      try {
                        localStorage.setItem(receipt, String(last))
                        setSince(last)
                      } catch {
                        toast.error(t.common.actionImpossible)
                      }
                    }}
                  >
                    <Check />
                    {fr ? "Tout marquer lu" : "Mark all read"}
                  </Button>
                  {since > 0 && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        localStorage.removeItem(receipt)
                        setSince(0)
                      }}
                    >
                      24 h
                    </Button>
                  )}
                </div>
              )}
              {rows.slice(0, count).map((row) => (
                <div key={row.id} className="border-t py-2">
                  <p className="px-2 text-xs text-muted-foreground">
                    {new Date(row.started_at).toLocaleDateString(locale)}
                    {row.type === "nap" &&
                      row.ended_at &&
                      " · " + (fr ? "Réveil " : "Wake ") + new Date(row.ended_at).toLocaleString(locale)}
                    {row.type === "reminder" && " · " + new Date(String(row.metadata?.due)).toLocaleString(locale)}
                  </p>
                  <EventRow event={row} showIcon onClick={() => onEdit(row)} />
                  {row.type === "reminder" && row.metadata?.done !== "yes" && (
                    <Button
                      variant="outline"
                      onClick={async () => {
                        try {
                          await api.updateEvent(row.id, { metadata: { ...row.metadata, done: "yes" } }, row.updated_at)
                          await onChanged()
                        } catch {
                          toast.error(t.common.actionImpossible)
                        }
                      }}
                    >
                      <Check />
                      {fr ? "Terminé" : "Done"}
                    </Button>
                  )}
                </div>
              ))}
              {!rows.length && (
                <p className="px-2 py-5 text-sm text-muted-foreground">
                  {fr ? "Aucune entrée à afficher." : "Nothing to show."}
                </p>
              )}
              {rows.length > count && (
                <Button variant="ghost" onClick={() => setCount((x) => x + 25)}>
                  {fr ? "Afficher plus" : "Show more"}
                </Button>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
