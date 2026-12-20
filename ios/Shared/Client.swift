import Foundation
import Security
import ActivityKit

struct TimerAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let label: String
        let start: Date
    }
    let babyID: Int?
    let eventID: Int
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct Connection: Codable {
    let url: String
    let key: String

    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "BabyCare",
         kSecAttrAccount as String: "connection",
         kSecAttrAccessGroup as String: Bundle.main.object(forInfoDictionaryKey: "SharedGroup") as? String ?? ""]
    }

    static func load() throws -> Self {
        var request = query
        request[kSecReturnData as String] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { throw URLError(.userAuthenticationRequired) }
        return try JSONDecoder().decode(Connection.self, from: data)
    }

    func save() throws {
        let data = try JSONEncoder().encode(self)
        let attrs: [String:Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        let result = SecItemUpdate(Self.query as CFDictionary, attrs as CFDictionary)
        if result == errSecItemNotFound {
            let item = Self.query.merging(attrs) { _, rhs in rhs }
            guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else {
                throw URLError(.cannotCreateFile)
            }
        } else if result != errSecSuccess { throw URLError(.cannotWriteToFile) }
    }

    func read(_ action: String = "summary", eventID: Int? = nil) async throws -> Summary {
        guard let base = URL(string: url), base.scheme == "https", base.host != nil,
              base.user == nil, base.password == nil, base.query == nil, base.fragment == nil else {
            throw URLError(.badURL)
        }
        var request = URLRequest(url: base.appending(path: "api/v1/" + action), timeoutInterval: 10)
        request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
        if action != "summary" {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            let payload: [String:Int] = eventID.map { ["id": $0] } ?? [:]
            request.httpBody = try JSONEncoder().encode(payload)
        }
        let session = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode
        if status == 401 { throw URLError(.userAuthenticationRequired) }
        guard status == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(Summary.self, from: data)
    }
}
