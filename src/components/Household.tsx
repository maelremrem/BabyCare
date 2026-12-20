import { Maintenance } from "./Maintenance"
import { Parents } from "./Parents"
import { currentParent } from "@/lib/identity"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { DisplayControls } from './DisplayControls'
import type { DisplaySync } from '@/hooks/useDisplaySync'
import { ArrowDown, ArrowUp, Expand, RotateCcw, Trash2 } from "lucide-react"
import { isDemoMode, journal } from "@/lib/api"
import { defaults, usePreferences } from "@/lib/preferences"
import { useI18n } from "@/lib/i18n"
import type { BabyEvent } from "@/lib/types"
import { Button } from "./ui/button"
import { Input } from "./ui/input"

interface Diagnostics {
  version: string
  node: string
  uptime: number
  events: number
  database_bytes: number
  timezone: string
  backup: { lastLocal: string | null; lastReplica: string | null; replica: boolean; error: boolean }
}
interface MiniSettings {
  fps: number
  sensitivity: number
  english: boolean
  flip: boolean
  animations: boolean
  revision: string
}
interface Key {
  mini: number | null
  settings: MiniSettings | null
  board: string | null
  firmware: string | null
  last_seen: string | null
  id: number
  name: string
  control: number
}
interface Log {
  id: number
  operation: "INSERT" | "UPDATE" | "DELETE"
  logged_at: string
  event: BabyEvent
}

export function Logbook({ onChanged, refreshKey }: { onChanged: () => Promise<void>; refreshKey: number }) {
  const { locale, t } = useI18n()
  const fr = locale === "fr"
  const [trash, setTrash] = useState(true)
  const [log, setLog] = useState<Log[]>([])
  const [cursors, setCursors] = useState<number[]>([])
  const before = cursors[cursors.length - 1] || ""
  useEffect(() => {
    let active = true
    journal<Log[]>("log?trash=" + Number(trash) + "&before=" + before)
      .then((rows) => {
        if (active) setLog(rows)
      })
      .catch(() => toast.error(t.common.appUnavailable))
    return () => {
      active = false
    }
  }, [refreshKey, trash, before, t])
  const labels = fr
    ? { INSERT: "Ajout", UPDATE: "Avant modification", DELETE: "Suppression" }
    : { INSERT: "Added", UPDATE: "Before edit", DELETE: "Deleted" }
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap gap-2">
        {[true, false].map((flag) => (
          <Button
            variant={trash === flag ? "default" : "outline"}
            key={String(flag)}
            onClick={() => {
              setCursors([])
              setTrash(flag)
            }}
          >
            {flag ? (fr ? "Corbeille" : "Trash") : fr ? "Modifications" : "Change history"}
          </Button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {fr ? "Conservation de 30 jours" : "30-day retention"} · {log.length === 0 && t.common.none}
      </p>
      {log.map((row) => (
        <div key={row.id} className="flex items-center justify-between gap-3 border-t py-2 text-sm">
          <div className="min-w-0 break-words">
            <span className="text-xs text-muted-foreground">
              {new Date(row.logged_at.replace(" ", "T") + "Z").toLocaleString(locale)} ·{" "}
              {labels[row.operation]}
            </span>
            <p>
              {[
                t.eventLabels[row.event.type],
                row.event.value_real,
                row.event.value_text,
                row.event.metadata?.dose,
                row.event.caregiver,
                row.event.notes
              ]
                .filter((v) => v != null)
                .join(" · ")}
            </p>
          </div>
          {trash && (
            <Button
              variant="outline"
              aria-label={fr ? "Restaurer" : "Restore"}
              onClick={async () => {
                try {
                  await journal("log/" + row.id + "/restore", "POST")
                  await onChanged()
                } catch {
                  toast.error(t.common.actionImpossible)
                }
              }}
            >
              <RotateCcw />
            </Button>
          )}
        </div>
      ))}
      <div className="flex gap-2">
        {before && (
          <Button variant="outline" onClick={() => setCursors((c) => c.slice(0, -1))}>
            {fr ? "Retour" : "Back"}
          </Button>
        )}
        {log.length === 50 && (
          <Button variant="outline" onClick={() => setCursors((c) => [...c, log[49].id])}>
            {fr ? "Suite" : "Next"}
          </Button>
        )}
      </div>
    </section>
  )
}

function MiniControls({ device, refresh }: { device: Key; refresh: () => void }) {
  const { locale, t } = useI18n()
  const fr = locale === "fr"
  const settings = device.settings
  const [saving, setSaving] = useState(false)
  return (
    <details className="space-y-2 text-sm">
      <summary className="cursor-pointer text-primary">
        {fr ? "Configurer le Mini" : "Configure Mini"}
      </summary>
      <p>
        {device.last_seen
          ? [device.board, device.firmware, new Date(device.last_seen).toLocaleString(locale)].join(" · ")
          : fr
            ? "En attente de connexion"
            : "Waiting for connection"}
      </p>
      <form
        key={settings?.revision}
        className="grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          setSaving(true)
          try {
            await journal("keys/" + device.id + "/mini", "PUT", {
              fps: Number(data.get("fps")),
              sensitivity: Number(data.get("sensitivity")),
              flip: data.has("flip"),
              english: data.has("english"),
              animations: data.has("animations")
            })
            toast.success(
              fr
                ? "Réglages enregistrés pour la prochaine synchronisation"
                : "Settings saved for the next sync"
            )
            refresh()
          } catch {
            toast.error(t.common.actionImpossible)
          } finally {
            setSaving(false)
          }
        }}
      >
        <label>
          {fr ? "Fluidité" : "Frame rate"}{" "}
          <select className="rounded border bg-background p-2" name="fps" defaultValue={settings?.fps ?? 30}>
            {[5, 15, 30, 60].map((f) => (
              <option key={f} value={f}>
                {f} fps
              </option>
            ))}
          </select>
        </label>
        <label>
          {fr ? "Sensibilité" : "Sensitivity"}{" "}
          <select
            className="rounded border bg-background p-2"
            name="sensitivity"
            defaultValue={settings?.sensitivity ?? 1}
          >
            {(fr ? ["Faible", "Normale", "Haute"] : ["Low", "Normal", "High"]).map((label, i) => (
              <option key={i} value={i}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input name="flip" type="checkbox" defaultChecked={settings?.flip} />{" "}
          {fr ? "Retourner l’écran" : "Flip screen"}
        </label>
        <label>
          <input name="animations" type="checkbox" defaultChecked={settings?.animations ?? true} /> Animations
        </label>
        <label>
          <input name="english" type="checkbox" defaultChecked={settings?.english} /> English
        </label>
        <Button disabled={saving}>{fr ? "Envoyer les réglages" : "Send settings"}</Button>
      </form>
    </details>
  )
}

function Integrations({ refreshKey }: { refreshKey: number }) {
  const { locale, t } = useI18n()
  const fr = locale === "fr"
  const [diag, setDiag] = useState<Diagnostics>()
  const [mini, setMini] = useState(false)
  const [keys, setKeys] = useState<Key[]>([])
  const [token, setToken] = useState("")
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let active = true
    Promise.all([journal<Diagnostics>("diagnostics"), journal<Key[]>("keys")])
      .then(([d, k]) => {
        if (active) {
          setDiag(d)
          setKeys(k)
        }
      })
      .catch(() => toast.error(t.common.appUnavailable))
    return () => {
      active = false
    }
  }, [refreshKey, refresh, t])
  return (
    <div className="min-w-0 space-y-4">
      <section className="space-y-3 rounded-2xl border bg-card p-4">
        <h3 className="font-semibold">{fr ? "Appareils associés" : "Connected devices"}</h3>
        <p className="text-sm text-muted-foreground">
          {fr ? "Une clé par appareil, limitée à ce bébé." : "One key per device, limited to this profile."}{" "}
          <a className="text-primary underline" href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
            OpenAPI v1
          </a>
        </p>
        {keys.map((k) => (
          <div key={k.id} className="border-b pb-2">
            <div className="flex items-center justify-between gap-2 break-all text-sm">
              {k.name} · {k.mini ? "BabyCare Mini" : k.control ? t.ux.sleep : fr ? "Lecture" : "Read"}
              <Button
                variant="ghost"
                aria-label={fr ? "Révoquer" : "Revoke"}
                onClick={async () => {
                  if (!confirm((fr ? "Révoquer " : "Revoke ") + k.name + " ?")) return
                  try {
                    await journal("keys/" + k.id, "DELETE")
                    setToken("")
                    setRefresh((x) => x + 1)
                  } catch {
                    toast.error(t.common.actionImpossible)
                  }
                }}
              >
                <Trash2 />
              </Button>
            </div>
            {k.mini && <MiniControls device={k} refresh={() => setRefresh((x) => x + 1)} />}
          </div>
        ))}
        <form
          className="space-y-3 text-sm"
          onSubmit={async (e) => {
            e.preventDefault()
            const form = e.currentTarget
            const data = new FormData(form)
            try {
              const result = await journal<{ key: string }>("keys", "POST", {
                name: data.get("name"),
                mini,
                control: mini || data.has("control")
              })
              setToken(result.key)
              setRefresh((x) => x + 1)
              setMini(false)
              form.reset()
            } catch {
              toast.error(t.common.actionImpossible)
            }
          }}
        >
          <Input
            required
            name="name"
            placeholder="Home Assistant"
            aria-label={fr ? "Nom de l’appareil" : "Device name"}
            maxLength={60}
          />
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={mini} onChange={(e) => setMini(e.target.checked)} /> BabyCare Mini
          </label>
          {mini ? (
            <p>
              {fr
                ? "Cette clé autorise les biberons, les couches et le sommeil. Colle-la dans le portail Wi-Fi du Mini."
                : "This key allows bottles, diapers and sleep. Paste it in the Mini Wi-Fi portal."}
            </p>
          ) : (
            <label className="flex items-center gap-2">
              <input name="control" type="checkbox" />
              {fr ? "Autoriser le contrôle du sommeil" : "Allow sleep control"}
            </label>
          )}
          <Button variant="outline">{fr ? "Générer une clé" : "Generate key"}</Button>
        </form>
        {token && (
          <div className="space-y-2 text-sm">
            <p>
              {fr
                ? "Copie la clé maintenant, elle ne sera plus affichée."
                : "Copy the key now. It is shown only once."}
            </p>
            <Input readOnly value={token} onFocus={(e) => e.target.select()} />
            <Button onClick={() => setToken("")}>OK</Button>
          </div>
        )}
      </section>
      {diag && (
        <section className="space-y-2 rounded-2xl border bg-card p-4 text-sm">
          <h3 className="font-semibold">{fr ? "Diagnostic" : "Diagnostics"}</h3>
          <p>
            BabyCare {diag.version} · Node {diag.node} · {diag.timezone}
          </p>
          <p>
            SQLite · {(diag.database_bytes / 1048576).toFixed(2)} MB · {diag.events}{" "}
            {fr ? "entrées" : "entries"}
          </p>
          <p>
            {fr ? "En ligne depuis" : "Uptime"} · {Math.floor(diag.uptime / 60)} min
          </p>
          <p>
            {fr ? "Sauvegarde auto" : "Auto backup"} ·{" "}
            {diag.backup.lastLocal ? new Date(diag.backup.lastLocal).toLocaleString(locale) : "—"}
          </p>
          <p>
            NAS ·{" "}
            {diag.backup.lastReplica
              ? new Date(diag.backup.lastReplica).toLocaleString(locale)
              : diag.backup.replica
                ? "…"
                : "—"}
          </p>
          <Maintenance fr={fr} />
          {diag.backup.error && (
            <p role="alert" className="text-destructive">
              {fr ? "Échec de sauvegarde" : "Backup failed"}
            </p>
          )}
        </section>
      )}
    </div>
  )
}

export function Household({ babyId, refreshKey, displaySync }: { displaySync?: DisplaySync; babyId: number; refreshKey: number }) {
  const { locale, t } = useI18n()
  const fr = locale === "fr"
  const [prefs, change] = usePreferences(babyId)
  const labels: Record<string, string> = {
    breast: t.tracking.feeding,
    bottle: t.tracking.bottle,
    diaper: t.tracking.diaper,
    sleep: t.ux.sleep,
    day: "24 h",
    next: fr ? "Estimation" : "Estimate"
  }
  const toggle = (list: string[], key: string) =>
    list.includes(key) ? list.filter((x) => x !== key) : [...list, key]
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className="min-w-0 space-y-4 rounded-2xl border bg-card p-4 text-sm">
        <h3 className="font-semibold">{fr ? "Affichage et préférences" : "Display and preferences"}</h3>
        <DisplayControls fr={fr} sync={displaySync} prefs={prefs} change={change} />
        <label className="grid gap-1">
          {fr ? "Prénom du parent ou de la nounou" : "Caregiver name"}
          <Input maxLength={60} disabled={!!currentParent} value={currentParent?.name??prefs.name} onChange={(e) => change({ name: e.target.value })} />
        </label>
        <label className="grid gap-1">
          {fr
            ? "Biberons favoris en ml, séparés par des virgules"
            : "Favorite volumes in ml, comma separated"}
          <Input
            maxLength={50}
            value={prefs.favorites}
            onChange={(e) => change({ favorites: e.target.value })}
          />
        </label>
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={prefs.night}
            onChange={(e) => change({ night: e.target.checked })}
          />
          {fr ? "Mode nuit automatique" : "Automatic night mode"}
        </label>
        {prefs.night && (
          <div className="grid grid-cols-2 gap-2">
            {(["start", "end"] as const).map((key) => (
              <Input
                key={key}
                type="time"
                aria-label={key === "start" ? (fr ? "Début de nuit" : "Night starts") : (fr ? "Fin de nuit" : "Night ends")}
                onBlur={() => { if (!prefs[key]) change({ [key]: defaults[key] }) }}
                value={prefs[key]}
                onChange={(e) => change({ [key]: e.target.value })}
              />
            ))}
          </div>
        )}
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={prefs.reminders}
            onChange={(e) => change({ reminders: e.target.checked })}
          />
          {fr ? "Rappels dans l’application" : "In-app reminders"}
        </label>
        {!isDemoMode && !currentParent && (
          <label className="flex items-start gap-2">
            <input
              className="mt-1"
              type="checkbox"
              checked={prefs.offline}
              onChange={(e) => change({ offline: e.target.checked })}
            />
            {fr
              ? "Appareil de confiance. Garder les saisies courantes hors ligne pendant une coupure, dans le stockage local jusqu’à synchronisation."
              : "Trusted device. Queue routine entries locally during outages until synced."}
          </label>
        )}
        {prefs.night && prefs.start === prefs.end && <p role="status">{fr ? "Horaires identiques, mode automatique inactif." : "Matching times disable automatic mode."}</p>}
        {prefs.wall && (
          <Button
            variant="outline"
            onClick={async () => {
              try {
                if (document.fullscreenElement) await document.exitFullscreen()
                else await document.documentElement.requestFullscreen()
              } catch {
                toast.info(fr ? "Ajoute BabyCare à l’écran d’accueil." : "Add BabyCare to your home screen.")
              }
            }}
          >
            <Expand />
            {fr ? "Plein écran" : "Full screen"}
          </Button>
        )}
        <h3 className="border-t pt-4 font-semibold">{fr ? "Cartes de l’accueil" : "Home cards"}</h3>
        {prefs.order.map((key, i) => (
          <div className="flex flex-wrap items-center gap-2" key={key}>
            <label className="flex flex-1 items-center gap-2">
              <input
                type="checkbox"
                checked={!prefs.hidden.includes(key)}
                onChange={() => change({ hidden: toggle(prefs.hidden, key) })}
              />
              {labels[key]}
            </label>
            <Button
              variant={prefs.wide.includes(key) ? "default" : "outline"}
              onClick={() => change({ wide: toggle(prefs.wide, key) })}
            >
              {fr ? "Large" : "Wide"}
            </Button>
            <Button
              size="icon"
              aria-label={(fr ? "Monter " : "Move up ") + labels[key]}
              variant="ghost"
              disabled={!i}
              onClick={() => {
                const order = [...prefs.order]
                order.splice(i, 1)
                order.splice(i - 1, 0, key)
                change({ order })
              }}
            >
              <ArrowUp />
            </Button>
            <Button size="icon" variant="ghost" disabled={i === prefs.order.length - 1}
              aria-label={(fr ? "Descendre " : "Move down ") + labels[key]}
              onClick={() => {
                const order = [...prefs.order]
                order.splice(i, 1)
                order.splice(i + 1, 0, key)
                change({ order })
              }}>
              <ArrowDown />
            </Button>
          </div>
        ))}
        <Button variant="outline" onClick={() => change({order: defaults.order, wide: defaults.wide, hidden: []})}>
          <RotateCcw />{fr ? "Réinitialiser les cartes" : "Reset cards"}
        </Button>
      </section>
      {!isDemoMode && <div className="grid gap-4"><Parents/>{!currentParent && <Integrations refreshKey={refreshKey} />}</div>}
    </div>
  )
}
