import Combine
import Foundation

/// Single source of truth. Persists to a JSON file in Application Support
/// after every mutation — small data, no database needed.
final class Store: ObservableObject {

    @Published private(set) var data: AppData

    /// The day the limits on screen were counted for. Publishing a new one
    /// redraws every row that says "left today".
    @Published private(set) var today: Date

    /// Exact copies of saved files that could not be read, newest first.
    @Published private(set) var damagedCopies: [URL] = []

    /// False while the saved file could be neither read nor copied. Writing
    /// then would destroy the only copy, so save() waits for a restore.
    @Published private(set) var canSave = true

    private let fileURL: URL
    private let now: () -> Date

    init(fileURL: URL? = nil, now: @escaping () -> Date = { Date() }) {
        let resolved: URL
        if let fileURL = fileURL {
            resolved = fileURL
        } else {
            let dir = (try? FileManager.default.url(for: .applicationSupportDirectory,
                                                    in: .userDomainMask,
                                                    appropriateFor: nil,
                                                    create: true))
                ?? FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            resolved = dir.appendingPathComponent("MillsBucks.json")
        }
        self.fileURL = resolved
        self.now = now
        today = Calendar.current.startOfDay(for: now())

        let saved = (try? Data(contentsOf: resolved)).flatMap { try? Backup.read($0) }
        data = saved?.data ?? Catalog.starterData()
        let readWhole = saved?.dropped == 0
        if !readWhole && FileManager.default.fileExists(atPath: resolved.path) {
            keepDamagedFile()
        }
        damagedCopies = findDamagedCopies()
        repair()
        save()
    }

    // MARK: - Derived state

    var rate: Double { data.rate }

    var kids: [Kid] { data.kids }

    var activeKid: Kid {
        data.kids.first { $0.id == data.activeKidID } ?? data.kids[0]
    }

    /// Ledger for the selected kid, newest first.
    var entries: [LedgerEntry] {
        data.entries
            .filter { $0.kidID == activeKid.id }
            .sorted { $0.date > $1.date }
    }

    var balance: Double {
        rounded(entries.reduce(0) { $0 + $1.signedAmount })
    }

    var lifetimeEarned: Double {
        rounded(entries.filter { $0.kind == .earn }.reduce(0) { $0 + $1.amount })
    }

    func total(_ kind: EntryKind, since date: Date) -> Double {
        rounded(entries.filter { $0.kind == kind && $0.date >= date }.reduce(0) { $0 + $1.amount })
    }

    func balance(for kid: Kid) -> Double {
        rounded(data.entries.filter { $0.kidID == kid.id }.reduce(0) { $0 + $1.signedAmount })
    }

    func entryCount(for kid: Kid) -> Int {
        data.entries.filter { $0.kidID == kid.id }.count
    }

    /// The rules this kid uses most, for the Home screen's quick-add list.
    func mostUsedEarnRules(limit: Int = 5) -> [Rule] {
        var counts: [String: Int] = [:]
        for entry in entries {
            if let id = entry.ruleID { counts[id, default: 0] += 1 }
        }
        let ranked = data.earnRules.enumerated().sorted { lhs, rhs in
            let l = counts[lhs.element.id] ?? 0
            let r = counts[rhs.element.id] ?? 0
            return l == r ? lhs.offset < rhs.offset : l > r
        }
        return ranked.prefix(limit).map(\.element)
    }

    func rules(_ kind: EntryKind) -> [Rule] {
        kind == .earn ? data.earnRules : data.spendRules
    }

    func rules(in category: RewardCategory) -> [Rule] {
        data.earnRules.filter { $0.categoryID == category.id }
    }

    // MARK: - Caps

    /// How many times an entry counted against its rule. Entries logged before
    /// caps existed carry no `qty`, so recover it from the amount where the
    /// rule is still around, and otherwise count the entry once.
    func quantity(of entry: LedgerEntry) -> Int {
        if let qty = entry.qty, qty > 0 { return qty }
        guard let ruleID = entry.ruleID,
              let rule = data.earnRules.first(where: { $0.id == ruleID }),
              rule.amount > 0 else { return 1 }
        let guess = Int((entry.amount / rule.amount).rounded())
        return guess > 0 ? guess : 1
    }

    /// nil when the rule has no cap.
    func capUse(for rule: Rule) -> CapUse? {
        guard let cap = rule.cap, cap.times > 0 else { return nil }
        let since = periodStart(cap.per)
        let used = entries
            .filter { $0.kind == .earn && $0.ruleID == rule.id && $0.date >= since }
            .reduce(0) { $0 + quantity(of: $1) }
        return CapUse(used: used, limit: cap.times, period: cap.per)
    }

    /// Call when the app comes back to the front, and at midnight.
    func refreshDay() {
        let day = Calendar.current.startOfDay(for: now())
        if day != today { today = day }
    }

    /// Midnight today, or the most recent Monday — weeks run Monday to Sunday.
    private func periodStart(_ per: CapPeriod) -> Date {
        let cal = Calendar.current
        let today = cal.startOfDay(for: now())
        guard per == .week else { return today }
        let back = (cal.component(.weekday, from: today) + 5) % 7
        return cal.date(byAdding: .day, value: -back, to: today) ?? today
    }

    // MARK: - Ledger

    @discardableResult
    func add(kind: EntryKind, title: String, amount: Double, emoji: String,
             note: String = "", ruleID: String? = nil, qty: Int = 1) -> LedgerEntry {
        let entry = LedgerEntry(kidID: activeKid.id, date: now(), kind: kind, title: title,
                                amount: rounded(amount), emoji: emoji, note: note,
                                ruleID: ruleID, qty: ruleID == nil ? nil : max(1, qty))
        data.entries.append(entry)
        save()
        return entry
    }

    func delete(entryID: UUID) {
        data.entries.removeAll { $0.id == entryID }
        save()
    }

    func restore(_ entry: LedgerEntry) {
        data.entries.append(entry)
        save()
    }

    func setNote(_ note: String, for entryID: UUID) {
        guard let i = data.entries.firstIndex(where: { $0.id == entryID }) else { return }
        data.entries[i].note = note
        save()
    }

    // MARK: - Settings

    func setRate(_ value: Double) {
        guard value > 0, value.isFinite else { return }
        data.rate = rounded(value)
        save()
    }

    func select(kid: Kid) {
        data.activeKidID = kid.id
        save()
    }

    func addKid(name: String, emoji: String) {
        let kid = Kid(name: name.isEmpty ? "Kid" : name, emoji: emoji.isEmpty ? "⭐️" : emoji)
        data.kids.append(kid)
        data.activeKidID = kid.id
        save()
    }

    func update(kid: Kid) {
        guard let i = data.kids.firstIndex(where: { $0.id == kid.id }) else { return }
        data.kids[i] = kid
        save()
    }

    /// Removing a kid removes their ledger too. Refuses to remove the last kid.
    func deleteKid(_ kid: Kid) {
        guard data.kids.count > 1 else { return }
        data.kids.removeAll { $0.id == kid.id }
        data.entries.removeAll { $0.kidID == kid.id }
        if data.activeKidID == kid.id { data.activeKidID = data.kids.first?.id }
        save()
    }

    func upsert(rule: Rule, kind: EntryKind) {
        let path: WritableKeyPath<AppData, [Rule]> = kind == .earn ? \.earnRules : \.spendRules
        if let i = data[keyPath: path].firstIndex(where: { $0.id == rule.id }) {
            data[keyPath: path][i] = rule
        } else {
            data[keyPath: path].append(rule)
        }
        save()
    }

    func deleteRule(id: String, kind: EntryKind) {
        if kind == .earn {
            data.earnRules.removeAll { $0.id == id }
        } else {
            data.spendRules.removeAll { $0.id == id }
        }
        save()
    }

    // MARK: - Backup

    func exportJSON() -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        encoder.dateEncodingStrategy = .iso8601
        return (try? encoder.encode(data)) ?? Data()
    }

    /// Replaces everything with a backup from this app or the web app. Throws,
    /// changing nothing, when the backup cannot be used. Returns how many of its
    /// entries could not be read and were left out.
    @discardableResult
    func importJSON(_ raw: Data) throws -> Int {
        let backup = try Backup.read(raw)
        data = backup.data
        canSave = true
        repair()
        save()
        return backup.dropped
    }

    // MARK: - Damaged data

    private static let damagedPrefix = "MillsBucks-damaged-"

    private func keepDamagedFile() {
        let copy = fileURL.deletingLastPathComponent()
            .appendingPathComponent("\(Self.damagedPrefix)\(Int(now().timeIntervalSince1970)).json")
        do { try FileManager.default.copyItem(at: fileURL, to: copy) } catch { canSave = false }
    }

    private func findDamagedCopies() -> [URL] {
        let folder = fileURL.deletingLastPathComponent()
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return files
            .filter { $0.lastPathComponent.hasPrefix(Self.damagedPrefix) }
            .sorted { $0.lastPathComponent > $1.lastPathComponent }
    }

    func deleteDamagedCopy(_ url: URL) {
        try? FileManager.default.removeItem(at: url)
        damagedCopies = findDamagedCopies()
    }

    func eraseAll() {
        data = Catalog.starterData()
        repair()
        save()
    }

    // MARK: - Internals

    private func rounded(_ v: Double) -> Double { (v * 100).rounded() / 100 }

    /// v1 -> v2: the starter catalog gained per-rule caps. Copy them onto rules
    /// the user already has, matched by id. Runs once, so a cap they later
    /// clear stays cleared and rules they created themselves are never touched.
    private func migrateCaps() {
        guard data.version < AppData.currentVersion else { return }
        let defaults = Dictionary(uniqueKeysWithValues:
            Catalog.earnRules.compactMap { rule in rule.cap.map { (rule.id, $0) } })
        for i in data.earnRules.indices where data.earnRules[i].cap == nil {
            if let cap = defaults[data.earnRules[i].id] { data.earnRules[i].cap = cap }
        }
        data.version = AppData.currentVersion
    }

    /// Guarantees the invariants every view relies on: at least one kid, a valid
    /// selection, a sane rate, and a non-empty catalog.
    private func repair() {
        if data.kids.isEmpty { data.kids = [Kid(name: "My Kid")] }
        if data.activeKidID == nil || !data.kids.contains(where: { $0.id == data.activeKidID }) {
            data.activeKidID = data.kids[0].id
        }
        if !(data.rate > 0) || !data.rate.isFinite { data.rate = Catalog.defaultRate }
        if data.earnRules.isEmpty { data.earnRules = Catalog.earnRules }
        migrateCaps()
        for i in data.earnRules.indices where (data.earnRules[i].cap?.times ?? 1) <= 0 {
            data.earnRules[i].cap = nil
        }
        if data.spendRules.isEmpty { data.spendRules = Catalog.spendRules }
        if data.categories.isEmpty { data.categories = Catalog.categories }
    }

    private func save() {
        guard canSave else { return }
        let encoder = JSONEncoder()
        encoder.outputFormatting = .prettyPrinted
        guard let raw = try? encoder.encode(data) else { return }
        try? raw.write(to: fileURL, options: .atomic)
    }
}
