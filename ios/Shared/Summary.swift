import Foundation

struct Summary: Decodable {
    struct Timer: Decodable {
        let id: Int
        let type: String
        let started_at: String
        let sleep_kind: String?

        var start: Date? {
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            return formatter.date(from: started_at) ?? ISO8601DateFormatter().date(from: started_at)
        }

        var label: String {
            switch type {
            case "nap": return sleep_kind == "night" ? "Nuit" : "Sieste"
            case "breast_left": return "Tétée gauche"
            case "breast_right": return "Tétée droite"
            default: return "Chrono"
            }
        }
    }
    let baby_id: Int
    let daily_milk: Double
    let daily_diapers: Int
    let sleep_today: Int
    let sleeping: Bool
    let can_control: Bool
    let timer: Timer?
}

struct LiveTimer {
    let babyID: Int
    let eventID: Int
    let start: Date
    let label: String

    init?(_ summary: Summary) {
        guard let timer = summary.timer, let date = timer.start,
              ["nap", "breast_left", "breast_right"].contains(timer.type),
              timer.id > 0, summary.baby_id > 0 else { return nil }
        babyID = summary.baby_id
        eventID = timer.id
        start = date
        label = timer.label
    }

    func matches(baby: Int?, event: Int) -> Bool {
        babyID == baby && eventID == event
    }
}
