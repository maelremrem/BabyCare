import { useState } from "react"
import { X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useI18n } from "@/lib/i18n"
import { EVENT_LABELS, type EventType } from "@/lib/types"

interface Filters {
  period: string
  customFrom: string
  customTo: string
  selectedTypes: EventType[]
  search: string
  caregiver: string
}

type Favorite = Filters & { name: string }

function readFavorites(key: string): Favorite[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "[]")
    if (!Array.isArray(data)) return []
    return data
      .filter(
        (item) =>
          item &&
          typeof item.name === "string" &&
          item.name.trim() &&
          ["today", "yesterday", "7", "30", "all", "custom"].includes(item.period) &&
          [item.customFrom, item.customTo, item.search, item.caregiver].every(
            (value) => typeof value === "string"
          ) &&
          Array.isArray(item.selectedTypes) &&
          item.selectedTypes.every(
            (type: unknown) =>
              typeof type === "string" && Object.prototype.hasOwnProperty.call(EVENT_LABELS, type)
          )
      )
      .slice(0, 8)
  } catch {
    return []
  }
}

interface Props {
  storageKey: string
  filters: Filters
  invalid: boolean
  onApply: (filters: Filters) => void
}

export function HistoryPresets({ storageKey, filters, invalid, onApply }: Props) {
  const {
    t: { history: labels }
  } = useI18n()
  const [favorites, setFavorites] = useState(() => readFavorites(storageKey))
  const [draft, setDraft] = useState("")
  const name = draft.trim()
  const disabled =
    invalid ||
    !name ||
    favorites.length >= 8 ||
    favorites.some((item) => item.name.toLowerCase() === name.toLowerCase())

  function update(next: Favorite[]) {
    try {
      if (next.length) localStorage.setItem(storageKey, JSON.stringify(next))
      else localStorage.removeItem(storageKey)
      setFavorites(next)
      setDraft("")
    } catch {
      toast.error(labels.storageError)
    }
  }

  return (
    <details className="min-w-0 md:col-span-3">
      <summary className="cursor-pointer py-3 text-sm font-medium">
        {labels.favorites} ({favorites.length})
      </summary>
      <div className="flex flex-wrap gap-2">
        {favorites.map((item) => (
          <div key={item.name} className="flex max-w-full rounded-lg border">
            <Button className="h-11 min-w-0" variant="ghost" onClick={() => onApply(item)}>
              <span className="truncate">{item.name}</span>
            </Button>
            <Button
              variant="ghost"
              className="size-11 shrink-0"
              aria-label={labels.deleteFavorite + " " + item.name}
              onClick={() => update(favorites.filter((other) => other !== item))}
            >
              <X />
            </Button>
          </div>
        ))}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!disabled) update([...favorites, { ...filters, name }])
        }}
      >
        <Input
          className="h-11 min-w-0"
          maxLength={40}
          aria-label={labels.favoriteName}
          placeholder={labels.favoriteName}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button className="h-11" disabled={disabled}>
          {labels.saveFavorite}
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">{labels.localFavorites}</p>
    </details>
  )
}
