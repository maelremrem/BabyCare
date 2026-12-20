import { groups, type NoticeFilter } from "../../server/notice-filter"
import { useI18n } from "@/lib/i18n"
import { Input } from "./ui/input"
export function NoticeOptions({
  filter,
  onChange,
  external = false
}: {
  filter?: NoticeFilter
  onChange: (next: NoticeFilter) => void
  external?: boolean
}) {
  const { locale } = useI18n()
  const fr = locale === "fr"
  const value = filter ?? { muted: [], quiet: false, from: "22:00", to: "07:00" }
  const labels = fr
    ? ["Repas", "Sommeil", "Couches", "Santé", "Autres"]
    : ["Feeding", "Sleep", "Diapers", "Health", "Other"]
  return (
    <details className="space-y-3 rounded-xl border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        {external
          ? fr
            ? "Filtres du webhook"
            : "Webhook filters"
          : fr
            ? "Filtres sur cet appareil"
            : "Filters on this device"}
      </summary>
      <div className="grid grid-cols-2 gap-3">
        {groups.map((g, i) => (
          <label key={g} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={!value.muted.includes(g)}
              onChange={(e) =>
                onChange({
                  ...value,
                  muted: e.target.checked ? value.muted.filter((x) => x !== g) : [...value.muted, g]
                })
              }
            />
            {labels[i]}
          </label>
        ))}
      </div>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={value.quiet}
          onChange={(e) => onChange({ ...value, quiet: e.target.checked })}
        />
        {fr ? "Plage silencieuse" : "Quiet hours"}
      </label>
      {value.quiet && (
        <div className="grid grid-cols-2 gap-2">
          {(["from", "to"] as const).map((field, i) => (
            <label key={field} className="min-w-0">
              {(fr ? ["Début", "Fin"] : ["From", "To"])[i]}
              <Input
                className="min-w-0"
                type="time"
                required
                value={value[field]}
                onChange={(e) => {
                  if (e.target.value) onChange({ ...value, [field]: e.target.value })
                }}
              />
            </label>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {external
          ? fr
            ? "Heure du serveur. Aucun envoi différé."
            : "Server time. No delayed delivery."
          : fr
            ? "Heure locale. Les actions masquées restent dans le journal."
            : "Local time. Hidden actions stay in the journal."}
      </p>
    </details>
  )
}
