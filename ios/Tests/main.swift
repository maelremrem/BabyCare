import Foundation

func decode(_ timer: String, baby: Int = 7) throws -> Summary {
    let json = """
    {"baby_id":\(baby),"daily_milk":120,"daily_diapers":2,"sleep_today":360,"sleeping":false,"can_control":true,"timer":\(timer)}
    """
    return try JSONDecoder().decode(Summary.self, from: Data(json.utf8))
}

let night = #"{"id":12,"type":"nap","sleep_kind":"night","started_at":"2026-12-20T01:00:00.500Z"}"#
let active = LiveTimer(try decode(night))
precondition(active?.label == "Nuit")
precondition(active?.matches(baby: 7, event: 12) == true)
precondition(active?.matches(baby: 8, event: 12) == false)
precondition(active?.matches(baby: 7, event: 13) == false)
let stopped = LiveTimer(try decode("null"))
precondition(stopped == nil)
let malformed = LiveTimer(try decode(#"{"id":12,"type":"nap","started_at":"invalid"}"#))
precondition(malformed == nil)
let left = LiveTimer(try decode(#"{"id":13,"type":"breast_left","started_at":"2026-12-20T01:00:00Z"}"#))
precondition(left?.label == "Tétée gauche")
let nap = LiveTimer(try decode(#"{"id":14,"type":"nap","started_at":"2026-12-20T01:00:00Z"}"#))
precondition(nap?.label == "Sieste")
print("Live timer model checks passed")
