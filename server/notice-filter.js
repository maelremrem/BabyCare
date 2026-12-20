export const groups = ["feeding", "sleep", "diaper", "health", "other"]
export function validFilter(filter) {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/
  return (
    !!filter &&
    Array.isArray(filter.muted) &&
    filter.muted.length <= groups.length &&
    filter.muted.every((g) => groups.includes(g)) &&
    typeof filter.quiet === "boolean" &&
    typeof filter.from === "string" &&
    typeof filter.to === "string" &&
    time.test(filter.from) &&
    time.test(filter.to)
  )
}
export function accepts(filter, type, date) {
  if (!filter) return true
  const group =
    type === "nap"
      ? "sleep"
      : type === "diaper"
        ? "diaper"
        : ["bottle", "breast_left", "breast_right", "pump_left", "pump_right", "food"].includes(type)
          ? "feeding"
          : [
                "medication",
                "temperature",
                "height",
                "weight",
                "vitamin",
                "irritation",
                "regurgitation"
              ].includes(type)
            ? "health"
            : "other"
  if (filter.muted.includes(group)) return false
  if (!filter.quiet || filter.from === filter.to) return true
  const hour = String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0")
  return filter.from < filter.to
    ? hour < filter.from || hour >= filter.to
    : hour < filter.from && hour >= filter.to
}
