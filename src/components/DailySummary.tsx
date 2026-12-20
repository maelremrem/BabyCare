import { useMemo, useRef, useState } from "react"
import { ClipboardCopy, Share2, NotebookText } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { completedDays, dailySummary, summaryDate } from "@/lib/dailySummary"
import { useI18n } from "@/lib/i18n"
import type { BabyEvent } from "@/lib/types"

export function DailySummary({
  events,
  filtered,
  from,
  to
}: {
  events: BabyEvent[]
  filtered: boolean
  from?: string
  to?: string
}) {
  const {
    locale,
    t: { history: labels }
  } = useI18n()
  const [selected, setSelected] = useState("")
  const [expanded, setExpanded] = useState(false)
  const preview = useRef<HTMLTextAreaElement>(null)
  const groups = useMemo(
    () => (expanded ? completedDays(events, from, to) : {}),
    [events, expanded, from, to]
  )
  const days = Object.keys(groups).sort().reverse()
  const day = groups[selected] ? selected : days[0]
  const text = day ? dailySummary(day, groups[day], locale, filtered) : ""

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(labels.copiedDay)
    } catch {
      preview.current?.focus()
      preview.current?.select()
      toast.info(labels.manualCopy)
    }
  }

  async function share() {
    try {
      await navigator.share({ text })
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) toast.error(labels.shareFailed)
    }
  }

  return (
    <details
      className="rounded-2xl border bg-card px-4 py-2"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="cursor-pointer py-3 text-sm font-semibold">
        <NotebookText className="mr-2 inline size-5 text-primary" aria-hidden="true" />
        {labels.dailySummary}
      </summary>
      {expanded &&
        (day ? (
          <div className="space-y-3 pb-3">
            <select
              aria-label={labels.summaryDay}
              className="h-11 w-full rounded-lg border bg-background px-3 text-sm"
              value={day}
              onChange={(event) => setSelected(event.target.value)}
            >
              {days.map((key) => (
                <option key={key} value={key}>
                  {summaryDate(key, locale)}
                </option>
              ))}
            </select>
            <p className="text-sm text-muted-foreground">{labels.dayHint}</p>
            <Textarea
              ref={preview}
              aria-label={labels.dayPreview}
              readOnly
              value={text}
              className="min-h-36 max-h-80 leading-relaxed"
            />
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11" onClick={copy}>
                <ClipboardCopy />
                {labels.copyDay}
              </Button>
              {typeof navigator.share === "function" && (
                <Button variant="outline" className="min-h-11" onClick={share}>
                  <Share2 />
                  {labels.shareDay}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <p className="pb-3 text-sm text-muted-foreground">{labels.noDay}</p>
        ))}
    </details>
  )
}
