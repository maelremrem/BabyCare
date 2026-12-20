import { showSaved } from "@/lib/saved"
import { usePreferences } from "@/lib/preferences"
import { TimeChoices } from "./TimeChoices"
import { useEffect, useRef, useState } from "react"
import { SortableTiles } from "./SortableTiles"
import {
  Bath, CircleDot, Droplets, HeartPulse, MessageSquarePlus, Milk, Moon, Pill, Shirt, Thermometer, WalletCards
} from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { MeasurementPicker } from "@/components/MeasurementPicker"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { TemperaturePicker } from "@/components/TemperaturePicker"
import { formatNumber } from "@/lib/numbers"
import { api } from "@/lib/api"
import { interpolate, localizedErrorMessage, useI18n } from "@/lib/i18n"
import { BABY_VITAMINS, hasBottleFeeding, hasBreastFeeding, IRRITATION_LOCATIONS, REGURGITATION_AMOUNTS, type EventType, type FeedingType, type RegurgitationAmount } from "@/lib/types"

interface ActionGridProps {
  babyId?: number
  expectedTimer?: number
  nextBreast: "breast_left" | "breast_right"
  feedingType: FeedingType
  bottleDefaultQuantity?: number
  canRepeatBottle?: boolean
  onChanged: () => Promise<void>
  onOpenCare: () => void
  onTimerStartAttempt?: () => void
  onTimerStartFailed?: () => void
}

const actionClass = "h-20 min-w-0 whitespace-normal flex-col gap-2 rounded-2xl border-border bg-card text-sm font-semibold tracking-wide shadow-none active:scale-[.97] sm:h-24"
const activeBreastClass = "border-primary/50 text-primary"

export function ActionGrid({ babyId, expectedTimer = 0, canRepeatBottle=false, nextBreast, feedingType, bottleDefaultQuantity = 150, onChanged, onOpenCare, onTimerStartAttempt, onTimerStartFailed }: ActionGridProps) {
  const { locale, t } = useI18n()
  const [prefs, change] = usePreferences(babyId)
  const [ago,setAgo] = useState(0)
  const repeat = useRef<ReturnType<typeof setTimeout> | null>(null)
  const repeated = useRef(false)
  const cancelRepeat = () => { if (repeat.current) clearTimeout(repeat.current) }
  const busy = useRef(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<{type: EventType; message: string} | null>(null)
  const [temperatureOpen, setTemperatureOpen] = useState(false)
  const [irritationOpen, setIrritationOpen] = useState(false)
  const [regurgitationOpen, setRegurgitationOpen] = useState(false)
  const [vitaminOpen, setVitaminOpen] = useState(false)
  const [observationOpen, setObservationOpen] = useState(false)
  const [diaperOpen, setDiaperOpen] = useState(false)
  const [pumpOpen, setPumpOpen] = useState(false)
  const [pumpSide, setPumpSide] = useState<"pump_left" | "pump_right">("pump_left")
  const [pumpQuantity, setPumpQuantity] = useState(150)
  const [bottleOpen, setBottleOpen] = useState(false)
  const [bottleQuantity, setBottleQuantity] = useState(bottleDefaultQuantity)
  const [temperature, setTemperature] = useState(37)
  const [temperatureNotes, setTemperatureNotes] = useState("")
  const [irritationNotes, setIrritationNotes] = useState("")
  const [regurgitationNotes, setRegurgitationNotes] = useState("")
  const [regurgitationAmount, setRegurgitationAmount] = useState<RegurgitationAmount>("medium")
  const [vitaminNotes, setVitaminNotes] = useState("")
  const [observationNotes, setObservationNotes] = useState("")
  const [locations, setLocations] = useState<string[]>([])
  const [vitamins, setVitamins] = useState<string[]>([])

  useEffect(() => {
    if (!bottleOpen && !diaperOpen && !temperatureOpen && !pumpOpen && !irritationOpen && !vitaminOpen && !regurgitationOpen && !observationOpen) setAgo(0)
  }, [bottleOpen,diaperOpen,temperatureOpen,pumpOpen,irritationOpen,vitaminOpen,regurgitationOpen,observationOpen])
  useEffect(()=>cancelRepeat,[])
  const refreshAfterSave = async () => {
    try { await onChanged() }
    catch { toast.warning(t.ux.refreshError) }
  }
  const start = async (type: EventType, label: string, night = false) => {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    setFailure(null)
    onTimerStartAttempt?.()
    try {
      const entry = await api.startEvent(type, night ? { sleep_kind: "night" } : undefined, expectedTimer)
      showSaved(entry,interpolate(t.actions.started, { label }),locale==="fr",onChanged)
      if (!entry.queued) await refreshAfterSave()
    } catch (error) {
      onTimerStartFailed?.()
      const message = localizedErrorMessage(error, t, t.common.actionImpossible)
      setFailure({ type, message })
      toast.error(message)
    } finally { busy.current = false; setSaving(false) }
  }

  const create = async (type: EventType, payload: Parameters<typeof api.createEvent>[0], label: string) => {
    if (busy.current) return false
    busy.current = true
    setSaving(true)
    setFailure(null)
    try {
      const entry = await api.createEvent({ ...payload, type, ...(ago && (type==="diaper" || type==="bottle" || type==="temperature" || type==="observation" || type.startsWith("pump_") || type==="irritation" || type==="vitamin" || type==="regurgitation") ? {started_at:new Date(Date.now()-ago*60000).toISOString()} : {}) })
      setAgo(0)
      showSaved(entry,interpolate(t.actions.recorded, { label }),locale==="fr",onChanged)
      if (!entry.queued) await refreshAfterSave()
      return true
    } catch (error) {
      const message = localizedErrorMessage(error, t, t.common.actionImpossible)
      setFailure({ type, message })
      toast.error(message)
      return false
    } finally { busy.current = false; setSaving(false) }
  }
  const saveLabel = (type: EventType) => saving ? t.ux.saving : failure?.type === type ? t.ux.retry : t.common.save
  const errorMessage = (type: EventType) => failure?.type === type
    ? <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">{failure.message}</p>
    : null

  return (
    <>
      <fieldset disabled={saving} className="min-w-0 space-y-3" aria-busy={saving}>
      <legend className="sr-only">{t.tracking.quickActions}</legend>
      <SortableTiles
        customOrder={prefs.tiles}
        visibleCount={prefs.visible}
        onOrderChange={tiles => change({ tiles })}
        labels={{
          breast_left: t.actions.leftBreast, breast_right: t.actions.rightBreast,
          night: locale==="fr"?"Nuit":"Night", bottle: t.eventLabels.bottle, diaper: t.eventLabels.diaper, nap: t.eventLabels.nap,
          temperature: t.eventLabels.temperature, care: t.actions.careBath, pump: t.actions.pump,
          clothes_change: t.eventLabels.clothes_change, irritation: t.eventLabels.irritation,
          regurgitation: t.eventLabels.regurgitation, vitamin: t.eventLabels.vitamin, observation: t.actions.addObservation
        }}
        secondaryLabel={t.ux.otherActions} primary={<>
        {hasBreastFeeding(feedingType) ? (
          <>
            <Button key="breast_left" variant="outline" className={`${actionClass} ${nextBreast === "breast_left" ? activeBreastClass : ""}`} onClick={() => start("breast_left", t.eventLabels.breast_left)}>
              <Milk className="size-6" /> {t.actions.leftBreast}
            </Button>
            <Button key="breast_right" variant="outline" className={`${actionClass} ${nextBreast === "breast_right" ? activeBreastClass : ""}`} onClick={() => start("breast_right", t.eventLabels.breast_right)}>
              <Milk className="size-6" /> {t.actions.rightBreast}
            </Button>
          </>
        ) : null}
        {hasBottleFeeding(feedingType) ? (
          <Button key="bottle" variant="outline" className={actionClass}
            onPointerDown={e=>{
              if(!canRepeatBottle || e.button!==0 || e.currentTarget.closest(".tile-editing")) return
              repeated.current=false
              cancelRepeat()
              repeat.current=setTimeout(()=>{ repeated.current=true; void create("bottle",{type:"bottle",value_real:bottleDefaultQuantity},t.eventLabels.bottle+" · "+bottleDefaultQuantity+" ml") },700)
            }}
            onPointerUp={cancelRepeat} onPointerCancel={cancelRepeat} onPointerLeave={cancelRepeat}
            onClick={() => {
            if (repeated.current) { repeated.current=false; return }
            setAgo(0)
            setBottleQuantity(bottleDefaultQuantity)
            setBottleOpen(true)
          }}>
            <Milk className="size-6" /> {t.eventLabels.bottle}
            {canRepeatBottle && <span aria-hidden className="text-[11px] text-muted-foreground">{locale==="fr"?"Maintenir":"Hold"} · {bottleDefaultQuantity} ml</span>}
          </Button>
        ) : null}
        <Popover key="diaper" open={diaperOpen} onOpenChange={open => { if (!busy.current) {setAgo(0);setDiaperOpen(open)} }}>
          <PopoverTrigger asChild>
            <Button variant="outline" className={actionClass}><WalletCards className="size-6" /> {t.eventLabels.diaper}</Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-2" align="center">
            <TimeChoices value={ago} set={setAgo} />
            {Object.entries(t.diaperTypes).map(([value, label]) => (
              <Button key={value} variant="ghost" className="h-12 w-full justify-start" onClick={async () => {
                if (!await create("diaper", { type: "diaper", metadata: { diaper_type: value } }, `${t.eventLabels.diaper} · ${label.toLowerCase()}`)) return
                setDiaperOpen(false)
              }}>
                {label}
              </Button>
            ))}
          </PopoverContent>
        </Popover>

        <Button key="nap" variant="outline" className={actionClass} onClick={() => start("nap", t.eventLabels.nap)}>
          <Moon className="size-6" /> {t.eventLabels.nap}
        </Button>

        <Button key="night" variant="outline" className={actionClass} onClick={() => start("nap",locale==="fr"?"Nuit":"Night",true)}>
          <Moon className="size-6 fill-current" /> {locale==="fr"?"Nuit":"Night"}
        </Button>
      </>} secondary={<>
        <Button key="temperature" variant="outline" className={actionClass} onClick={() => setTemperatureOpen(true)}>
          <Thermometer className="size-6" /> {t.eventLabels.temperature}
        </Button>

        <Button key="care" variant="outline" className={actionClass} onClick={onOpenCare}>
          <Bath className="size-6" /> {t.actions.careBath}
        </Button>
        <Button key="pump" variant="outline" className={actionClass} onClick={() => {
          setPumpSide(nextBreast === "breast_left" ? "pump_left" : "pump_right")
          setPumpOpen(true)
        }}>
          <Milk className="size-6" /> {t.actions.pump}
        </Button>
        <Button key="clothes_change" variant="outline" className={actionClass} onClick={() => create("clothes_change", { type: "clothes_change" }, t.actions.clothesChanged)}>
          <Shirt className="size-6" /> {t.eventLabels.clothes_change}
        </Button>
        <Button key="irritation" variant="outline" className={actionClass} onClick={() => setIrritationOpen(true)}>
          <HeartPulse className="size-6" /> {t.eventLabels.irritation}
        </Button>
        <Button key="regurgitation" variant="outline" className={actionClass} onClick={() => setRegurgitationOpen(true)}>
          <Droplets className="size-6" /> {t.eventLabels.regurgitation}
        </Button>
        <Button key="vitamin" variant="outline" className={actionClass} onClick={() => setVitaminOpen(true)}>
          <Pill className="size-6" /> {t.eventLabels.vitamin}
        </Button>
        <Button key="observation" variant="outline" className={actionClass} onClick={() => setObservationOpen(true)}>
          <MessageSquarePlus className="size-6" /> {t.actions.addObservation}
        </Button>
      </>} />
      </fieldset>
      {!temperatureOpen && !bottleOpen && !pumpOpen && !irritationOpen && !regurgitationOpen && !vitaminOpen && !observationOpen && failure ? <p role="alert" className="text-sm text-destructive">{failure.message}</p> : null}

      <Dialog open={pumpOpen} onOpenChange={open => { if (!busy.current) setPumpOpen(open) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Milk /> {t.actions.pump}</DialogTitle>
            <DialogDescription>{t.actions.pumpDescription}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {(["pump_left", "pump_right"] as const).map((side) => (
              <Button key={side} className="h-12" aria-pressed={pumpSide === side} variant={pumpSide === side ? "default" : "outline"} onClick={() => setPumpSide(side)}>
                {side === "pump_left" ? t.eventLabels.breast_left : t.eventLabels.breast_right}
              </Button>
            ))}
          </div>
          <MeasurementPicker value={pumpQuantity} onChange={setPumpQuantity} min={10} max={1000} step={10} decimals={0} unit="ml" label={t.actions.pump} stepLabel="10 ml" />
          {errorMessage(pumpSide)}
          <TimeChoices value={ago} set={setAgo} />
          <DialogFooter>
            <Button className="h-12" disabled={saving} onClick={async () => {
              if (await create(pumpSide, { type: pumpSide, value_real: pumpQuantity }, `${t.eventLabels[pumpSide]} · ${pumpQuantity} ml`)) setPumpOpen(false)
            }}>{saveLabel(pumpSide)}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bottleOpen} onOpenChange={open => { if (!busy.current) {setAgo(0);setBottleOpen(open)} }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Milk /> {t.eventLabels.bottle}</DialogTitle>
            <DialogDescription>{t.actions.bottleDescription}</DialogDescription>
          </DialogHeader>
          <MeasurementPicker
            value={bottleQuantity}
            onChange={setBottleQuantity}
            min={10}
            max={1000}
            step={10}
            decimals={0}
            unit="ml"
            label={t.eventLabels.bottle}
            stepLabel="10 ml"
          />
          <div className="flex flex-wrap gap-2">{[...new Set(prefs.favorites.split(/[,; ]+/).map(Number))].filter(n=>Number.isInteger(n) && n>0 && n<=1000).slice(0,6).map(n=>
            <Button type="button" className="min-h-11 flex-1 px-2 text-xs" key={n} variant={n===bottleQuantity?"default":"outline"} onClick={()=>setBottleQuantity(n)}>{n} ml</Button>)}</div>
          {errorMessage("bottle")}
          <TimeChoices value={ago} set={setAgo} />
          <DialogFooter>
            <Button className="h-12" disabled={saving} onClick={async () => {
              if (!await create("bottle", { type: "bottle", value_real: bottleQuantity }, `${t.eventLabels.bottle} · ${bottleQuantity} ml`)) return
              setBottleOpen(false)
            }}>{saveLabel("bottle")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={temperatureOpen} onOpenChange={open => { if (!busy.current) setTemperatureOpen(open) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Thermometer /> {t.eventLabels.temperature}</DialogTitle>
            <DialogDescription>{t.actions.temperatureDescription}</DialogDescription>
          </DialogHeader>
          <TemperaturePicker value={temperature} onChange={setTemperature} />
          <Textarea value={temperatureNotes} onChange={(event) => setTemperatureNotes(event.target.value)} placeholder={t.common.optionalObservation} />
          {errorMessage("temperature")}
          <TimeChoices value={ago} set={setAgo} />
          <DialogFooter>
            <Button className="h-12" disabled={saving} onClick={async () => {
              if (!await create("temperature", { type: "temperature", value_real: temperature, notes: temperatureNotes }, `${t.eventLabels.temperature} · ${formatNumber(temperature, 1, locale)} °C`)) return
              setTemperatureNotes("")
              setTemperatureOpen(false)
            }}>{saveLabel("temperature")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={irritationOpen} onOpenChange={(open) => {
        if (busy.current) return
        setIrritationOpen(open)
        if (!open) {
          setLocations([])
          setIrritationNotes("")
        }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.eventLabels.irritation}</DialogTitle>
            <DialogDescription>{t.actions.irritationDescription}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {IRRITATION_LOCATIONS.map((item) => (
              <Button
                key={item}
                type="button"
                aria-pressed={locations.includes(item)}
                variant={locations.includes(item) ? "default" : "outline"}
                className="h-11"
                onClick={() => setLocations((current) => current.includes(item) ? current.filter((location) => location !== item) : [...current, item])}
              >
                <CircleDot /> {t.irritationLocations[item]}
              </Button>
            ))}
          </div>
          <Textarea value={irritationNotes} onChange={(event) => setIrritationNotes(event.target.value)} placeholder={t.common.observation} />
          {errorMessage("irritation")}
          <TimeChoices value={ago} set={setAgo} />
          <DialogFooter>
            <Button className="h-12" disabled={saving || locations.length === 0} onClick={async () => {
              if (!await create("irritation", {
                type: "irritation",
                metadata: { locations: locations.map((location) => location.toLowerCase()) },
                notes: irritationNotes
              }, `${t.eventLabels.irritation} · ${locations.map((location) => t.irritationLocations[location as keyof typeof t.irritationLocations]).join(", ")}`)) return
              setIrritationOpen(false)
            }}>{saveLabel("irritation")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={regurgitationOpen} onOpenChange={(open) => {
        if (busy.current) return
        setRegurgitationOpen(open)
        if (!open) {
          setRegurgitationAmount("medium")
          setRegurgitationNotes("")
        }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Droplets className="text-primary" /> {t.eventLabels.regurgitation}</DialogTitle>
            <DialogDescription>{t.actions.regurgitationDescription}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-2">
            {REGURGITATION_AMOUNTS.map((amount) => (
              <Button
                key={amount}
                type="button"
                aria-pressed={regurgitationAmount === amount}
                variant={regurgitationAmount === amount ? "default" : "outline"}
                className="h-11"
                onClick={() => setRegurgitationAmount(amount)}
              >
                {t.regurgitationAmounts[amount]}
              </Button>
            ))}
          </div>
          <Textarea value={regurgitationNotes} onChange={(event) => setRegurgitationNotes(event.target.value)} placeholder={t.common.optionalObservation} />
          {errorMessage("regurgitation")}
          <TimeChoices value={ago} set={setAgo} />
          <DialogFooter>
            <Button className="h-12" disabled={saving} onClick={async () => {
              if (!await create("regurgitation", {
                type: "regurgitation",
                metadata: { amount: regurgitationAmount },
                notes: regurgitationNotes
              }, `${t.eventLabels.regurgitation} · ${t.regurgitationAmounts[regurgitationAmount].toLowerCase()}`)) return
              setRegurgitationOpen(false)
            }}>{saveLabel("regurgitation")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={vitaminOpen} onOpenChange={(open) => {
        if (busy.current) return
        setVitaminOpen(open)
        if (!open) {
          setVitamins([])
          setVitaminNotes("")
        }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.eventLabels.vitamin}</DialogTitle>
            <DialogDescription>{t.actions.vitaminDescription}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {BABY_VITAMINS.map((item) => (
              <Button
                key={item}
                type="button"
                aria-pressed={vitamins.includes(item)}
                variant={vitamins.includes(item) ? "default" : "outline"}
                className="h-11"
                onClick={() => setVitamins((current) => current.includes(item) ? current.filter((vitamin) => vitamin !== item) : [...current, item])}
              >
                <CircleDot /> {t.vitamins[item]}
              </Button>
            ))}
          </div>
          <Textarea value={vitaminNotes} onChange={(event) => setVitaminNotes(event.target.value)} placeholder={t.common.observation} />
          {errorMessage("vitamin")}
          <TimeChoices value={ago} set={setAgo} />
          <DialogFooter>
            <Button className="h-12" disabled={saving || vitamins.length === 0} onClick={async () => {
              if (!await create("vitamin", {
                type: "vitamin",
                metadata: { vitamins },
                notes: vitaminNotes
              }, `${t.eventLabels.vitamin} · ${vitamins.map((vitamin) => t.vitamins[vitamin as keyof typeof t.vitamins]).join(", ")}`)) return
              setVitaminOpen(false)
            }}>{saveLabel("vitamin")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={observationOpen} onOpenChange={(open) => {
        if (busy.current) return
        setObservationOpen(open)
        if (!open) setObservationNotes("")
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><MessageSquarePlus className="text-primary" /> {t.actions.addObservation}</DialogTitle>
            <DialogDescription>{t.actions.freeObservationDescription}</DialogDescription>
          </DialogHeader>
          <Textarea
            autoFocus
            className="min-h-32"
            value={observationNotes}
            onChange={(event) => setObservationNotes(event.target.value)}
            placeholder={t.actions.observationPlaceholder}
          />
          {errorMessage("observation")}
          <TimeChoices value={ago} set={setAgo} />
          <DialogFooter>
            <Button className="h-12" disabled={saving || !observationNotes.trim()} onClick={async () => {
              if (!await create("observation", { type: "observation", notes: observationNotes }, t.eventLabels.observation)) return
              setObservationOpen(false)
            }}>{saveLabel("observation")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
