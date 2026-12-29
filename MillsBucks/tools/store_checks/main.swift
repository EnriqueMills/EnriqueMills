// Runs the iOS app's storage code for real. SwiftUI needs a simulator, but
// Store, Backup, Models and Catalog need only Foundation and Combine:
//
//   cd MillsBucks && swiftc ios/MillsBucks/{Models,Catalog,Backup,Store}.swift \
//     tools/store_checks/main.swift -o /tmp/store_checks && /tmp/store_checks tools/fixtures
import Combine
import Foundation

var failures = 0
func check(_ name: String, _ ok: Bool, _ got: Any = "") {
    print((ok ? "  PASS " : "  FAIL ") + name + (ok ? "" : "  got=\(got)"))
    if !ok { failures += 1 }
}

let fixtures = URL(fileURLWithPath: CommandLine.arguments[1])
func fixture(_ name: String) -> Data { try! Data(contentsOf: fixtures.appendingPathComponent(name + ".json")) }

/// A new empty folder's data file.
func freshFile() -> URL {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent("mb-" + UUID().uuidString)
    try! FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder.appendingPathComponent("MillsBucks.json")
}

func rule(_ id: String, in store: Store) -> Rule { store.data.earnRules.first { $0.id == id }! }
func log(_ id: String, in store: Store, qty: Int = 1) {
    let r = rule(id, in: store)
    store.add(kind: .earn, title: r.title, amount: r.amount * Double(qty), emoji: r.emoji, ruleID: r.id, qty: qty)
}

print("-- saving and reopening --")
do {
    let file = freshFile()
    let store = Store(fileURL: file)
    log("s_championship", in: store); log("a_assign_a", in: store)
    let reopened = Store(fileURL: file)
    check("history survives a relaunch", reopened.balance == 101.5, reopened.balance)
    check("a healthy file leaves no damaged copy", reopened.damagedCopies.isEmpty && reopened.canSave)
}

print("-- damaged file --")
do {
    let file = freshFile()
    log("s_championship", in: Store(fileURL: file))
    let cut = try! Data(contentsOf: file).dropLast()
    try! Data(cut).write(to: file)
    let store = Store(fileURL: file)
    check("one copy is kept", store.damagedCopies.count == 1, store.damagedCopies)
    check("the copy is exact", (try? Data(contentsOf: store.damagedCopies[0])) == Data(cut))
    log("r_story", in: store)
    check("the app works and saves afterwards", Store(fileURL: file).balance == 1)
    store.deleteDamagedCopy(store.damagedCopies[0])
    check("the copy can be deleted", store.damagedCopies.isEmpty)
}
do {
    // one of two entries belongs to nobody: the good one loads, and the file is still kept
    let file = freshFile()
    let kid = UUID().uuidString, nobody = UUID().uuidString
    func entry(_ id: String) -> String {
        #"{"id":"\#(UUID().uuidString)","kidID":"\#(id)","date":0,"kind":"earn","title":"t","amount":5,"emoji":"e","note":""}"#
    }
    let partly = #"{"version":2,"rate":2.25,"kids":[{"id":"\#(kid)","name":"A","emoji":"e"}],"activeKidID":"\#(kid)","entries":[\#(entry(kid)),\#(entry(nobody))],"earnRules":[],"spendRules":[],"categories":[]}"#
    try! Data(partly.utf8).write(to: file)
    let store = Store(fileURL: file)
    check("partly damaged: what can be read is shown", store.balance == 5, store.balance)
    check("partly damaged: an exact copy is kept", store.damagedCopies.count == 1
          && (try? Data(contentsOf: store.damagedCopies[0])) == Data(partly.utf8))
}
do {
    // a folder that cannot be written to: there is nowhere to put a copy
    let file = freshFile()
    let folder = file.deletingLastPathComponent()
    try! Data("{".utf8).write(to: file)
    try! FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: folder.path)
    let store = Store(fileURL: file)
    check("no room for a copy: saving stops", !store.canSave)
    try! FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder.path)
    log("r_story", in: store)
    check("no room for a copy: the file is left alone", (try? Data(contentsOf: file)) == Data("{".utf8))
    try! store.importJSON(fixture("ios-backup"))
    check("a restore starts saving again", Store(fileURL: file).data.entries.count == 3)
}

print("-- backups --")
do {
    let store = Store(fileURL: freshFile())
    log("s_championship", in: store)
    let orphan = #"{"kids":[{"id":"a","name":"A"}],"entries":[{"kid":"z","ts":1,"kind":"earn","title":"t","amount":5}]}"#
    for (name, text) in [("not JSON", "hello"), ("no kids", #"{"kids":[],"entries":[]}"#), ("entries for nobody", orphan)] {
        var refused = false
        do { try store.importJSON(Data(text.utf8)) } catch { refused = true }
        check("refused: " + name, refused && store.balance == 100, store.balance)
    }

    let mixed = String(decoding: fixture("web-backup"), as: UTF8.self)
        .replacingOccurrences(of: #""kid": "q7m2zz98yy10""#, with: #""kid": "nobody""#)
    check("entries left out of a restore are counted", (try? store.importJSON(Data(mixed.utf8))) == 1 && store.data.entries.count == 2,
          store.data.entries.count)

    for name in ["ios-backup", "web-backup"] {
        check(name + ": nothing left out", (try? store.importJSON(fixture(name))) == 0)
        let first = store.data.entries[0]
        check(name + ": balance", store.balance == 6, store.balance)
        check(name + ": second kid", store.balance(for: store.kids[1]) == 1.5)
        check(name + ": date", first.date == ISO8601DateFormatter().date(from: "2026-12-01T18:30:00Z"), first.date)
        check(name + ": quantity and rule", first.qty == 2 && first.ruleID == "a_test_a")
        check(name + ": limit and category", rule("a_test_a", in: store).cap == RuleCap(times: 2, per: .day)
              && rule("a_test_a", in: store).categoryID == "academics")
    }

    try! store.importJSON(fixture("ios-backup"))
    let mine = try! JSONSerialization.jsonObject(with: store.exportJSON()) as! NSDictionary
    let theirs = try! JSONSerialization.jsonObject(with: fixture("ios-backup")) as! NSDictionary
    check("the iOS fixture is exactly what this app exports", mine == theirs, mine)
}

print("-- limits and midnight --")
do {
    var clock = ISO8601DateFormatter().date(from: "2026-12-28T12:00:00Z")!   // a Monday
    clock = Calendar.current.date(bySettingHour: 20, minute: 0, second: 0, of: clock)!
    let store = Store(fileURL: freshFile(), now: { clock })
    log("r_story", in: store); log("r_story", in: store); log("h_chores", in: store)
    check("two storybooks reach the day's limit", store.capUse(for: rule("r_story", in: store))!.isAtLimit)

    var redraws = 0
    let watch = store.objectWillChange.sink { redraws += 1 }
    store.refreshDay()
    check("same day: nothing is redrawn", redraws == 0, redraws)
    clock += 12 * 3600
    store.refreshDay()
    check("after midnight: rows are redrawn", redraws == 1, redraws)
    check("the day's limit resets", store.capUse(for: rule("r_story", in: store))!.left == 2)
    check("the week's limit does not", store.capUse(for: rule("h_chores", in: store))!.isAtLimit)
    clock += 6 * 86400
    check("the week's limit resets the next Monday", store.capUse(for: rule("h_chores", in: store))!.left == 1)
    watch.cancel()
}

print(failures == 0 ? "all store checks passed" : "\(failures) FAILED")
exit(failures == 0 ? 0 : 1)
