import { toast } from "sonner"
import { useClock } from "@/hooks/useClock"
import type { DisplaySync } from "@/hooks/useDisplaySync"
import { inNightMode, type Preferences } from "@/lib/preferences"
import { isDemoMode } from "@/lib/api"
import { Button } from "./ui/button"

type Props = {
  fr: boolean
  sync?: DisplaySync
  prefs: Preferences
  change: (patch: Partial<Preferences>) => boolean
}

export function DisplayControls({ fr, sync, prefs, change }: Props) {
  const now = useClock(30000)
  const manual = prefs.nightOverride && prefs.nightOverride.until > +now
  const night = inNightMode(prefs, now)
  const select = "rounded-xl border bg-background p-2 text-base"
  const messages = fr
    ? {
        waiting: "Synchronisation…",
        ready: "Synchronisé",
        offline: "Connexion indisponible. Nouvel essai automatique.",
        invalid: "Vérifie les volumes et les horaires.",
        conflict: "Les réglages diffèrent. Quelle version conserver ?"
      }
    : {
        waiting: "Syncing…",
        ready: "Synced",
        offline: "Unavailable. Retrying automatically.",
        invalid: "Check volumes and times.",
        conflict: "Settings differ. Which version should be kept?"
      }
  function persist(action: () => void) {
    try {
      action()
    } catch {
      toast.error(fr ? "Stockage local indisponible" : "Local storage unavailable")
    }
  }
  return (
    <>
      <label className="grid gap-1">
        {fr ? "Profil d’affichage" : "Display profile"}
        <select
          className={select}
          value={prefs.wall ? "wall" : prefs.compact ? "compact" : "standard"}
          onChange={(e) => change({ wall: e.target.value === "wall", compact: e.target.value === "compact" })}
        >
          <option value="standard">Standard</option>
          <option value="compact">Compact</option>
          <option value="wall">{fr ? "Tablette murale" : "Wall tablet"}</option>
        </select>
      </label>
      {prefs.wall && (
        <p>
          {fr ? "Écran maintenu allumé si le navigateur le permet." : "Keeps the screen on when supported."}
        </p>
      )}
      {sync && !isDemoMode && (
        <div className="space-y-2 rounded-xl bg-muted p-3">
          <label className="flex gap-2">
            <input
              type="checkbox"
              checked={sync.enabled}
              onChange={(e) => persist(() => sync.toggle(e.target.checked))}
            />
            {fr ? "Synchroniser mes préférences" : "Sync my preferences"}
          </label>
          <p className="text-sm">
            {fr
              ? "Cartes, raccourcis, volumes et horaires de nuit pour ce bébé et ce compte. Le profil reste sur cet appareil."
              : "Cards, shortcuts, volumes and night schedule for this baby and account. Display profile stays on this device."}
          </p>
          {sync.enabled && (
            <>
              <p role="status">{messages[sync.status]}</p>
              {sync.status === "conflict" && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => persist(() => sync.resolve(true))}>
                    {fr ? "Garder cet appareil" : "Keep this device"}
                  </Button>
                  {sync.canDownload && (
                    <Button onClick={() => persist(() => sync.resolve(false))}>
                      {fr ? "Utiliser le serveur" : "Use server"}
                    </Button>
                  )}
                </div>
              )}
              {sync.status === "offline" && (
                <Button variant="outline" onClick={sync.retry}>
                  {fr ? "Réessayer" : "Retry"}
                </Button>
              )}
            </>
          )}
        </div>
      )}
      <label className="grid gap-1">
        {fr ? "Raccourcis visibles" : "Visible shortcuts"}
        <select
          className={select}
          value={prefs.visible}
          onChange={(e) => change({ visible: Number(e.target.value) })}
        >
          <option value={0}>Auto</option>
          {[2, 4, 6, 8, 10, 12].map((n) => (
            <option key={n}>{n}</option>
          ))}
          <option value={14}>{fr ? "Tous" : "All"}</option>
        </select>
      </label>
      <Button variant="outline" onClick={() => change({ tiles: [], visible: 0 })}>
        {fr ? "Réinitialiser les raccourcis" : "Reset shortcuts"}
      </Button>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => change({ nightOverride: { enabled: !night, until: Date.now() + 3600000 } })}
        >
          {night ? (fr ? "Mode jour · 1 h" : "Day mode · 1 h") : fr ? "Mode nuit · 1 h" : "Night mode · 1 h"}
        </Button>
        {manual && (
          <Button variant="ghost" onClick={() => change({ nightOverride: undefined })}>
            {fr ? "Retour au planning" : "Resume schedule"}
          </Button>
        )}
      </div>
    </>
  )
}
