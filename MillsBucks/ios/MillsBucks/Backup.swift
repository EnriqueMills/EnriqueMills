import Foundation

/// Reads a backup from either app and refuses one that would lose the history
/// it claims to hold. Nothing on the device changes until this returns.
enum Backup {
    enum ReadError: Error { case unreadable, noKids, noUsableEntries }

    /// `dropped` counts entries left out because they have no kid or no usable amount.
    static func read(_ raw: Data) throws -> (data: AppData, dropped: Int) {
        guard var backup = decodeOwn(raw) ?? decodeWeb(raw) else { throw ReadError.unreadable }
        guard !backup.kids.isEmpty else { throw ReadError.noKids }

        let known = Set(backup.kids.map(\.id))
        let claimed = backup.entries.count
        backup.entries.removeAll { !known.contains($0.kidID) || !$0.amount.isFinite || $0.amount < 0 }
        if claimed > 0 && backup.entries.isEmpty { throw ReadError.noUsableEntries }
        return (backup, claimed - backup.entries.count)
    }

    /// An export writes ISO dates; the app's own file writes seconds since 2001.
    private static func decodeOwn(_ raw: Data) -> AppData? {
        let decoder = JSONDecoder()
        if let backup = try? decoder.decode(AppData.self, from: raw) { return backup }
        decoder.dateDecodingStrategy = .iso8601
        return try? decoder.decode(AppData.self, from: raw)
    }

    private static func decodeWeb(_ raw: Data) -> AppData? {
        (try? JSONDecoder().decode(WebBackup.self, from: raw))?.appData()
    }
}

/// The web app's backup: the same things under different names, with short text
/// ids where this app uses UUIDs and milliseconds where it uses dates.
private struct WebBackup: Decodable {
    struct WebKid: Decodable {
        var id: String
        var name: String
        var emoji: String?
    }

    struct WebEntry: Decodable {
        var kid: String
        var ts: Double
        var kind: EntryKind
        var title: String
        var amount: Double
        var emoji: String?
        var note: String?
        var ruleId: String?
        var qty: Int?
    }

    struct WebRule: Decodable {
        var id: String
        var title: String
        var amount: Double
        var emoji: String?
        var category: String?
        var cap: RuleCap?

        func rule(defaultEmoji: String) -> Rule {
            Rule(id: id, title: title, amount: amount, emoji: emoji ?? defaultEmoji,
                 categoryID: category, cap: cap)
        }
    }

    var v: Int?
    var rate: Double?
    var kids: [WebKid]
    var activeKid: String?
    var entries: [WebEntry]
    var earnRules: [WebRule]?
    var spendRules: [WebRule]?
    var categories: [RewardCategory]?

    func appData() -> AppData {
        var newID: [String: UUID] = [:]
        for kid in kids { newID[kid.id] = UUID() }

        return AppData(
            version: v ?? 1,
            rate: rate ?? Catalog.defaultRate,
            kids: kids.map { Kid(id: newID[$0.id] ?? UUID(), name: $0.name, emoji: $0.emoji ?? "⭐️") },
            activeKidID: activeKid.flatMap { newID[$0] },
            // An entry for a kid who is not in the backup keeps an id that matches
            // nobody, so that Backup.read counts it instead of never seeing it.
            entries: entries.map { entry in
                LedgerEntry(kidID: newID[entry.kid] ?? UUID(),
                            date: Date(timeIntervalSince1970: entry.ts / 1000),
                            kind: entry.kind,
                            title: entry.title,
                            amount: entry.amount,
                            emoji: entry.emoji ?? (entry.kind == .earn ? "⭐️" : "🎁"),
                            note: entry.note ?? "",
                            ruleID: entry.ruleId,
                            qty: entry.qty)
            },
            earnRules: (earnRules ?? []).map { $0.rule(defaultEmoji: "⭐️") },
            spendRules: (spendRules ?? []).map { $0.rule(defaultEmoji: "🎁") },
            categories: categories ?? [])
    }
}
