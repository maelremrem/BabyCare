import { useEffect, useState } from "react"
import { toast } from "sonner"
import { useI18n } from "@/lib/i18n"
import { currentParent, familyProtected, type Parent } from "@/lib/identity"
import { Button } from "./ui/button"
import { Input } from "./ui/input"

export function Parents() {
  const { locale, t } = useI18n()
  const fr = locale === "fr"
  const [rows, setRows] = useState<Parent[]>([])
  const [busy, setBusy] = useState(false)
  const path = "/api/auth/parents"
  useEffect(() => {
    if (!familyProtected || currentParent) return
    const c = new AbortController()
    fetch(path, { signal: c.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error()
        setRows(await r.json())
      })
      .catch(() => {
        if (!c.signal.aborted) toast.error(t.common.actionImpossible)
      })
    return () => c.abort()
  }, [t])
  if (currentParent)
    return (
      <p>
        {fr ? "Compte connecté" : "Signed in"} · {currentParent.name}
      </p>
    )
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
      <h3 className="font-semibold">{fr ? "Comptes des parents" : "Parent accounts"}</h3>
      {!familyProtected ? (
        <p>
          {fr
            ? "Active le mot de passe familial puis reconnecte-toi."
            : "Enable the family password and sign in again."}
        </p>
      ) : (
        <>
          <p className="text-muted-foreground">
            {fr
              ? "Chaque parent peut consulter et modifier le journal de tous les bébés. L’administration reste réservée au mot de passe familial."
              : "Parents can read and edit every baby’s journal. Administration requires the family password."}
          </p>
          {rows.map((row) => (
            <div key={row.id} className="flex items-center justify-between gap-2">
              <span className="break-all">{row.name}</span>
              <Button
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  if (!confirm((fr ? "Révoquer l’accès de " : "Revoke access for ") + row.name + " ?")) return
                  setBusy(true)
                  try {
                    const r = await fetch(path + "/" + row.id, {
                      method: "DELETE",
                      headers: { "X-BabyCare-Request": "1" }
                    })
                    if (!r.ok) throw Error()
                    setRows((old) => old.filter((x) => x.id !== row.id))
                  } catch {
                    toast.error(t.common.actionImpossible)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {fr ? "Retirer" : "Remove"}
              </Button>
            </div>
          ))}
          <form
            className="grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              const data = new FormData(form)
              setBusy(true)
              try {
                const r = await fetch(path, {
                  method: "POST",
                  headers: { "Content-Type": "application/json", "X-BabyCare-Request": "1" },
                  body: JSON.stringify({ name: data.get("name"), password: data.get("password") })
                })
                if (r.status === 409)
                  return toast.error(fr ? "Identifiant déjà utilisé" : "Name already in use")
                if (!r.ok) throw Error()
                const row = await r.json()
                setRows((old) => [...old, row])
                form.reset()
              } catch {
                toast.error(t.common.actionImpossible)
              } finally {
                setBusy(false)
              }
            }}
          >
            <label>
              {fr ? "Identifiant du parent" : "Parent username"}
              <Input name="name" required maxLength={60} autoComplete="off" />
            </label>
            <label>
              {fr
                ? "Mot de passe personnel (12 caractères minimum)"
                : "Personal password (12 characters minimum)"}
              <Input
                name="password"
                type="password"
                required
                minLength={12}
                maxLength={256}
                autoComplete="new-password"
              />
            </label>
            <Button disabled={busy}>{fr ? "Ajouter le parent" : "Add parent"}</Button>
          </form>
        </>
      )}
    </section>
  )
}
