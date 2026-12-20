import SwiftUI
import ActivityKit
import WidgetKit
import UserNotifications
import AppIntents

@MainActor
enum TimerDisplay {
    static func sync(_ data: Summary?) async {
        let running = data.flatMap { LiveTimer($0) }
        let activities = Activity<TimerAttributes>.activities
        let current = activities.first {
            running?.matches(baby: $0.attributes.babyID, event: $0.attributes.eventID) == true
        }
        for item in activities where item.id != current?.id {
            await item.end(nil, dismissalPolicy: .immediate)
        }
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: ["timer"])
        WidgetCenter.shared.reloadAllTimelines()
        guard let timer = running else { return }
        let start = timer.start
        let delay = UserDefaults.standard.integer(forKey: "minutes")
        let remaining = start.addingTimeInterval(Double(delay * 60)).timeIntervalSinceNow
        if delay > 0, remaining > 1 {
            let message = UNMutableNotificationContent()
            message.title = "BabyCare"
            message.body = "Pensez à vérifier le chrono."
            message.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: remaining, repeats: false)
            try? await center.add(UNNotificationRequest(identifier: "timer", content: message, trigger: trigger))
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let state = TimerAttributes.ContentState(label: timer.label, start: start)
        let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(3600))
        if let item = current {
            await item.update(content)
        } else {
            _ = try? Activity<TimerAttributes>.request(attributes: TimerAttributes(babyID: timer.babyID, eventID: timer.eventID),
                                                       content: content, pushType: nil)
        }
    }
}

struct StartSleep: AppIntent {
    static var title: LocalizedStringResource = "Démarrer le sommeil"
    static var openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        let data = try await Connection.load().read("sleep/start")
        await TimerDisplay.sync(data)
        return .result()
    }
}

struct EndSleep: AppIntent {
    static var title: LocalizedStringResource = "Terminer le sommeil"
    static var openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        let client = try Connection.load()
        let current = try await client.read()
        guard current.sleeping, let timer = current.timer else { throw URLError(.badServerResponse) }
        let data = try await client.read("sleep/stop", eventID: timer.id)
        await TimerDisplay.sync(data)
        return .result()
    }
}

struct BabyShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: StartSleep(), phrases: ["Démarrer le sommeil avec \(.applicationName)"],
                    shortTitle: "Démarrer le sommeil", systemImageName: "moon.fill")
        AppShortcut(intent: EndSleep(), phrases: ["Terminer le sommeil avec \(.applicationName)"],
                    shortTitle: "Réveil", systemImageName: "sunrise.fill")
    }
}

@main
struct BabyCareApp: App {
    var body: some Scene { WindowGroup { Dashboard() } }
}

struct Dashboard: View {
    @Environment(\.scenePhase) private var phase
    @State private var address = (try? Connection.load().url) ?? ""
    @State private var key = ""
    @State private var data: Summary?
    @State private var error = ""
    @State private var busy = false
    @AppStorage("minutes") private var minutes = 0

    @MainActor func refresh(_ action: String = "summary", save: Bool = false) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let client = save ? Connection(url: address, key: key) : try Connection.load()
            let value = try await client.read(action, eventID: action == "sleep/stop" ? data?.timer?.id : nil)
            if save { try client.save(); key = "" }
            data = value
            error = ""
            await TimerDisplay.sync(value)
        } catch let failure as URLError where failure.code == .userAuthenticationRequired && !save {
            data = nil
            await TimerDisplay.sync(nil)
            error = "Clé invalide ou révoquée. Enregistrez une nouvelle clé."
        } catch {
            self.error = "Vérifiez la connexion, la clé et le chrono sur BabyCare."
        }
    }

    var body: some View {
        NavigationStack {
            Form {
                if let data {
                    Section("Aujourd’hui") {
                        LabeledContent("Biberons", value: "\(Int(data.daily_milk)) ml")
                        LabeledContent("Couches", value: String(data.daily_diapers))
                        LabeledContent("Sommeil", value: "\(data.sleep_today / 60) min")
                        if let timer = data.timer, let start = timer.start {
                            LabeledContent(timer.label) { Text(start, style: .timer).monospacedDigit() }
                        }
                        Button(data.sleeping ? "Réveil" : "Démarrer le sommeil") {
                            Task { await refresh(data.sleeping ? "sleep/stop" : "sleep/start") }
                        }.disabled(busy || !data.can_control || (data.timer != nil && !data.sleeping))
                    }
                }
                if !error.isEmpty { Text(error).foregroundStyle(.red) }
                Section("Serveur") {
                    TextField("https://babycare.example", text: $address)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Clé API", text: $key)
                    Button("Tester et enregistrer") { Task { await refresh(save: true) } }
                        .disabled(key.isEmpty || address.isEmpty || busy)
                }
                Section("Notification locale") {
                    Stepper(minutes == 0 ? "Désactivée" : "Après \(minutes) min",
                            value: $minutes, in: 0...240, step: 5)
                    Button("Appliquer") {
                        Task {
                            if minutes > 0 {
                                let ok = try? await UNUserNotificationCenter.current()
                                    .requestAuthorization(options: [.alert, .sound])
                                if ok != true { error = "Autorisez les notifications dans Réglages."; return }
                            }
                            await refresh()
                        }
                    }
                }
            }
            .navigationTitle("BabyCare")
            .refreshable { await refresh() }
            .task(id: phase) {
                guard phase == .active else { return }
                while !Task.isCancelled {
                    if !address.isEmpty { await refresh() }
                    try? await Task.sleep(for: .seconds(30))
                }
            }
        }
    }
}
