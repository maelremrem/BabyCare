import { memo } from "react"
import { Clock3, Thermometer, Utensils } from "lucide-react"
import { Card, CardContent } from "./ui/card"
import { formatDuration } from "@/lib/dates"
import { useI18n } from "@/lib/i18n"
import { hasBottleFeeding, hasBreastFeeding, type FeedingType } from "@/lib/types"
import type { calculateHistoryStatistics } from "@/lib/historyStatistics"

function percentage(count: number, total: number) {
  return total ? Math.round((count / total) * 100) : 0
}

type Props = {
  statistics: ReturnType<typeof calculateHistoryStatistics>
  statisticsLoading: boolean
  feedingType: FeedingType
}
export const HistoryStatistics = memo(function HistoryStatistics({
  statistics,
  statisticsLoading,
  feedingType
}: Props) {
  const { locale, t } = useI18n()
  const breastEnabled = hasBreastFeeding(feedingType)
  const bottleEnabled = hasBottleFeeding(feedingType)
  const formatTemperature = (value: number | null) =>
    value == null
      ? "—"
      : `${new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)} °C`
  const feedingAverage =
    statistics.feeding.averageDurationSeconds == null
      ? "—"
      : formatDuration(Math.round(statistics.feeding.averageDurationSeconds), locale)
  const leftBreastDurationAverage =
    statistics.feeding.averageLeftDurationSeconds == null
      ? "—"
      : formatDuration(Math.round(statistics.feeding.averageLeftDurationSeconds), locale)
  const rightBreastDurationAverage =
    statistics.feeding.averageRightDurationSeconds == null
      ? "—"
      : formatDuration(Math.round(statistics.feeding.averageRightDurationSeconds), locale)
  const feedingIntervalAverage =
    statistics.feeding.averageIntervalSeconds == null
      ? "—"
      : formatDuration(Math.round(statistics.feeding.averageIntervalSeconds), locale)
  const bottleIntervalAverage =
    statistics.bottle.averageIntervalSeconds == null
      ? "—"
      : formatDuration(Math.round(statistics.bottle.averageIntervalSeconds), locale)
  const bottleQuantityAverage =
    statistics.bottle.averageQuantityMl == null
      ? "—"
      : `${new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: 0 }).format(statistics.bottle.averageQuantityMl)} ml`
  const stoolAverage =
    statistics.averageStoolIntervalSeconds == null
      ? "—"
      : formatDuration(Math.round(statistics.averageStoolIntervalSeconds), locale)
  return (
    <details className="rounded-2xl border bg-card p-4">
      <summary className="min-h-11 cursor-pointer text-sm font-semibold">{t.ux.statistics}</summary>
      <div className={`grid gap-3 ${breastEnabled && bottleEnabled ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        <Card data-testid="temperature-statistics" className="gap-4 border-chart-1/30 bg-card/80 py-5">
          <CardContent className="space-y-4 px-5">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-chart-1/15 text-chart-1">
                <Thermometer className="size-5" />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t.history.temperatureAverage}
                </p>
                <p className="mt-1 text-2xl font-semibold">
                  {statisticsLoading ? "—" : formatTemperature(statistics.temperature.average)}
                </p>
              </div>
            </div>
            {statisticsLoading ? (
              <p className="text-sm text-muted-foreground">{t.history.loading}</p>
            ) : statistics.temperature.count ? (
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg bg-muted/60 p-3">
                  <span className="text-muted-foreground">{t.history.minimum}</span>
                  <strong className="mt-1 block">{formatTemperature(statistics.temperature.minimum)}</strong>
                </div>
                <div className="rounded-lg bg-muted/60 p-3">
                  <span className="text-muted-foreground">{t.history.maximum}</span>
                  <strong className="mt-1 block">{formatTemperature(statistics.temperature.maximum)}</strong>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t.history.noMonthlyData}</p>
            )}
          </CardContent>
        </Card>

        {breastEnabled ? (
          <Card data-testid="feeding-statistics" className="gap-4 border-chart-2/30 bg-card/80 py-5">
            <CardContent className="space-y-4 px-5">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-xl bg-chart-2/15 text-chart-2">
                  <Utensils className="size-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t.history.feedingAverage}
                  </p>
                  <p className="mt-1 text-2xl font-semibold">{statisticsLoading ? "—" : feedingAverage}</p>
                  <p className="text-xs text-muted-foreground">{t.history.feedingDurationAverage}</p>
                </div>
              </div>
              {statisticsLoading ? (
                <p className="text-sm text-muted-foreground">{t.history.loading}</p>
              ) : statistics.feeding.total ? (
                <div className="grid gap-2 text-sm sm:grid-cols-3">
                  <div className="rounded-lg bg-muted/60 p-3">
                    <span className="text-muted-foreground">{t.history.feedingIntervalAverage}</span>
                    <strong className="mt-1 block">{feedingIntervalAverage}</strong>
                  </div>
                  <div className="rounded-lg bg-muted/60 p-3">
                    <span className="text-muted-foreground">{t.history.leftBreast}</span>
                    <strong className="mt-1 block">
                      {percentage(statistics.feeding.leftCount, statistics.feeding.total)} %{" "}
                      <span className="font-normal text-muted-foreground">
                        ({statistics.feeding.leftCount})
                      </span>
                    </strong>
                    <span className="mt-2 block text-xs text-muted-foreground">
                      {t.history.leftBreastDurationAverage}: {leftBreastDurationAverage}
                    </span>
                  </div>
                  <div className="rounded-lg bg-muted/60 p-3">
                    <span className="text-muted-foreground">{t.history.rightBreast}</span>
                    <strong className="mt-1 block">
                      {percentage(statistics.feeding.rightCount, statistics.feeding.total)} %{" "}
                      <span className="font-normal text-muted-foreground">
                        ({statistics.feeding.rightCount})
                      </span>
                    </strong>
                    <span className="mt-2 block text-xs text-muted-foreground">
                      {t.history.rightBreastDurationAverage}: {rightBreastDurationAverage}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t.history.noMonthlyData}</p>
              )}
            </CardContent>
          </Card>
        ) : null}

        {bottleEnabled ? (
          <Card
            data-testid={breastEnabled ? "bottle-statistics" : "feeding-statistics"}
            className="gap-4 border-chart-2/30 bg-card/80 py-5"
          >
            <CardContent className="space-y-4 px-5">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-xl bg-chart-2/15 text-chart-2">
                  <Utensils className="size-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t.history.bottleStatistics}
                  </p>
                  <p className="mt-1 text-2xl font-semibold">
                    {statisticsLoading ? "—" : bottleIntervalAverage}
                  </p>
                  <p className="text-xs text-muted-foreground">{t.history.bottleIntervalAverage}</p>
                </div>
              </div>
              {statisticsLoading ? (
                <p className="text-sm text-muted-foreground">{t.history.loading}</p>
              ) : statistics.bottle.total ? (
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-lg bg-muted/60 p-3">
                    <span className="text-muted-foreground">{t.history.averageQuantity}</span>
                    <strong className="mt-1 block">{bottleQuantityAverage}</strong>
                  </div>
                  <div className="rounded-lg bg-muted/60 p-3">
                    <span className="text-muted-foreground">{t.history.bottleCount}</span>
                    <strong className="mt-1 block">{statistics.bottle.total}</strong>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t.history.noMonthlyData}</p>
              )}
            </CardContent>
          </Card>
        ) : null}

        <Card data-testid="stool-statistics" className="gap-4 border-chart-3/30 bg-card/80 py-5">
          <CardContent className="space-y-4 px-5">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-chart-3/15 text-chart-3">
                <Clock3 className="size-5" />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t.history.stoolIntervalAverage}
                </p>
                <p className="mt-1 text-2xl font-semibold">{statisticsLoading ? "—" : stoolAverage}</p>
              </div>
            </div>
            {!statisticsLoading && statistics.stoolIntervalCount === 0 && (
              <p className="text-sm text-muted-foreground">{t.history.notEnoughStools}</p>
            )}
          </CardContent>
        </Card>
      </div>
    </details>
  )
})
