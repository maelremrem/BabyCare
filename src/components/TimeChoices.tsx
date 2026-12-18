import { useI18n } from "@/lib/i18n"
import { Button } from "./ui/button"

export function TimeChoices({ value, set }: { value: number; set: (v: number) => void }) {
  const { locale } = useI18n()
  return (
    <div className="flex flex-wrap gap-1">
      {[0, 5, 10, 15, 30].map((n) => (
        <Button
          type="button"
          className="min-h-11 flex-1 px-1 text-[11px]"
          key={n}
          aria-pressed={value === n}
          variant={value === n ? "default" : "outline"}
          onClick={() => set(n)}
        >
          {n ? (locale === "fr" ? "−" + n + " min" : n + "m ago") : locale === "fr" ? "Maintenant" : "Now"}
        </Button>
      ))}
    </div>
  )
}
