import { useState } from "react"
import { ApiError, maintenanceApi, type MaintenanceStatus } from "@/lib/api"
import { familyProtected } from "@/lib/identity"
import { Button } from "./ui/button"
import { Input } from "./ui/input"

export function Maintenance({ fr }: { fr: boolean }) {
  const [status, setStatus] = useState<MaintenanceStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [selected, setSelected] = useState("")
  const [confirm, setConfirm] = useState("")
  const [password, setPassword] = useState("")
  const date = (iso: string) => new Date(iso).toLocaleString(fr ? "fr-FR" : "en-GB")
  const labels: Record<string, string> = fr
    ? {
        backup_failed: "Sauvegarde échouée",
        restore_failed: "Restauration échouée",
        database_error: "Erreur SQLite",
        internal_error: "Erreur serveur",
        invalid_password: "Mot de passe incorrect",
        login_rate_limited: "Trop d’essais, patiente une minute."
      }
    : {
        backup_failed: "Backup failed",
        restore_failed: "Restore failed",
        database_error: "SQLite error",
        internal_error: "Server error",
        invalid_password: "Incorrect password",
        login_rate_limited: "Too many attempts. Wait a minute."
      }
  async function run(action: "backup" | "restore" | "refresh") {
    setBusy(true)
    setError("")
    try {
      if (action === "restore") {
        await maintenanceApi.restore(selected, password, confirm)
        window.location.reload()
        return
      }
      if (action === "backup") await maintenanceApi.backup()
      setStatus(await maintenanceApi.status())
    } catch (e) {
      setError(
        (e instanceof ApiError && e.code && labels[e.code]) ||
          (fr ? "Opération impossible. Actualise la liste." : "Operation failed. Refresh the list.")
      )
    } finally {
      setPassword("")
      setBusy(false)
    }
  }
  return (
    <details
      className="space-y-3 border-t pt-3"
      onToggle={(e) => {
        if (e.currentTarget.open && familyProtected && !busy) void run("refresh")
        else if (!e.currentTarget.open) {
          setPassword("")
          setConfirm("")
          setSelected("")
        }
      }}
    >
      <summary className="cursor-pointer font-semibold">
        {fr ? "Sauvegardes et erreurs" : "Backups and errors"}
      </summary>
      {!familyProtected ? (
        <p>
          {fr
            ? "Définis un mot de passe familial pour ouvrir la maintenance."
            : "Set a family password to enable maintenance."}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => run("backup")}>
              {fr ? "Sauvegarder maintenant" : "Back up now"}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => run("refresh")}>
              {fr ? "Actualiser" : "Refresh"}
            </Button>
          </div>
          {busy && <p role="status">{fr ? "En cours…" : "Working…"}</p>}
          {error && <p role="alert">{error}</p>}
          {status && (
            <>
              <p>
                {fr ? "Dernière vérification à la création" : "Last verification at creation"} ·{" "}
                {status.verified ? date(status.verified) : "—"}
              </p>
              <label className="grid gap-1">
                {fr ? "Sauvegarde locale" : "Local backup"}
                <select
                  disabled={busy}
                  className="w-full min-w-0 rounded-xl border bg-background p-2"
                  value={selected}
                  onChange={(e) => {
                    setSelected(e.target.value)
                    setConfirm("")
                    setPassword("")
                  }}
                >
                  <option value="">{fr ? "Choisir une copie" : "Select a snapshot"}</option>
                  {status.files.map((f) => (
                    <option key={f.name} value={f.name}>
                      {date(f.date)} · {Math.ceil(f.bytes / 1024)} KiB · {f.name.slice(-7, -3)}
                    </option>
                  ))}
                </select>
              </label>
              {selected && status.files.some((f) => f.name === selected) && (
                <div className="grid gap-2 rounded-xl border border-destructive p-3">
                  <p>
                    {fr
                      ? "Les profils et les saisies de tous les bébés seront remplacés. Les profils absents de la copie perdront aussi leurs clés. Les comptes restent en place. Termine les synchronisations et ferme les autres appareils. Une copie de sécurité sera créée."
                      : "All baby profiles and entries will be replaced. Missing profiles also lose their keys. Accounts stay in place. Finish syncing and close other devices. A safety copy will be created."}
                  </p>
                  <label>
                    {fr ? "Mot de passe familial" : "Family password"}
                    <Input
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                  <label>
                    {fr ? "Saisir RESTORE" : "Type RESTORE"}
                    <Input value={confirm} autoComplete="off" onChange={(e) => setConfirm(e.target.value)} />
                  </label>
                  <Button
                    variant="destructive"
                    disabled={busy || confirm !== "RESTORE" || !password}
                    onClick={() => run("restore")}
                  >
                    {fr ? "Restaurer tous les profils" : "Restore all profiles"}
                  </Button>
                </div>
              )}
              <h4 className="font-medium">{fr ? "Erreurs depuis le démarrage" : "Errors since startup"}</h4>
              {!status.errors.length && <p>{fr ? "Aucune erreur enregistrée" : "No errors recorded"}</p>}
              <ul className="max-h-48 overflow-auto">
                {status.errors.map((e, i) => (
                  <li key={i}>
                    {date(e.time)} · {labels[e.code] || e.code}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </details>
  )
}
