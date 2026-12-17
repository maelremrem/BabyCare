import { toast } from "sonner"
import { api } from "./api"
import type { BabyEvent } from "./types"

export function showSaved(event: BabyEvent, label: string, fr: boolean, changed: () => Promise<void>) {
  if (event.queued) {
    toast.info(fr ? "En attente sur cet appareil" : "Pending on this device")
    return
  }
  const until = Date.now() + 10000
  toast.success(label, {
    duration: 10000,
    action: {
      label: fr ? "Annuler" : "Undo",
      onClick: async () => {
        if (Date.now() > until) return
        try {
          await api.deleteEvent(event.id, event.updated_at)
          await changed()
        } catch {
          toast.error(fr ? "Vérifiez l’historique avant de réessayer." : "Check history before retrying.")
        }
      }
    }
  })
}
