import SwiftUI
import WidgetKit
import ActivityKit

struct Entry: TimelineEntry {
    let date: Date
    let data: Summary?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: .now, data: nil) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(placeholder(in: context))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            let data = try? await Connection.load().read()
            completion(Timeline(entries: [Entry(date: .now, data: data)],
                                policy: .after(Date().addingTimeInterval(900))))
        }
    }
}

struct DailyWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "BabyCareDaily", provider: Provider()) { entry in
            VStack(alignment: .leading, spacing: 6) {
                Text("BabyCare").font(.headline).foregroundStyle(.orange)
                if let data = entry.data {
                    Text("\(Int(data.daily_milk)) ml · \(data.daily_diapers) couches")
                    Text("Sommeil · \(data.sleep_today / 60) min")
                    if let start = data.timer?.start { Text(start, style: .timer).monospacedDigit() }
                    Text(entry.date, style: .time).font(.caption2).foregroundStyle(.secondary)
                } else { Text("Ouvrir BabyCare") }
            }.font(.caption).privacySensitive().containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("Aujourd’hui")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct TimerWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TimerAttributes.self) { context in
            HStack {
                Label(context.state.label, systemImage: "timer")
                Spacer()
                if context.isStale {
                    Label("À actualiser", systemImage: "arrow.clockwise")
                } else {
                    Text(context.state.start, style: .timer).monospacedDigit()
                }
            }.padding().privacySensitive()
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Text(context.state.label) }
                DynamicIslandExpandedRegion(.trailing) {
                    if context.isStale { Text("À actualiser") }
                    else { Text(context.state.start, style: .timer) }
                }
            } compactLeading: { Image(systemName: "timer") }
              compactTrailing: {
                if context.isStale { Image(systemName: "arrow.clockwise") }
                else { Text(context.state.start, style: .timer).frame(width: 64) }
              }
              minimal: { Image(systemName: context.isStale ? "arrow.clockwise" : "timer") }
        }
    }
}

@main
struct BabyWidgets: WidgetBundle {
    var body: some Widget { DailyWidget(); TimerWidget() }
}
