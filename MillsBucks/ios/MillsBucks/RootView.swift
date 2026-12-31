import SwiftUI

struct RootView: View {
    @EnvironmentObject private var store: Store
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        TabView {
            HomeView()
                .tabItem { Label("Home", systemImage: "house.fill") }
            EarnView()
                .tabItem { Label("Earn", systemImage: "plus.circle.fill") }
            SpendView()
                .tabItem { Label("Spend", systemImage: "gift.fill") }
            HistoryView()
                .tabItem { Label("History", systemImage: "list.bullet.rectangle.fill") }
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape.fill") }
        }
        // the app can stay open for days, so "left today" has to notice midnight
        .onChange(of: scenePhase) { phase in
            if phase == .active { store.refreshDay() }
        }
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged)
            .receive(on: DispatchQueue.main)) { _ in store.refreshDay() }
    }
}

/// Says so when saved history could not be read. Empty otherwise.
struct DamagedDataNotice: View {
    @EnvironmentObject private var store: Store

    var body: some View {
        if !store.canSave || !store.damagedCopies.isEmpty {
            Section {
                Label(store.canSave
                      ? "Some saved history could not be read. An exact copy of it is in Settings."
                      : "Saved history could not be read. It has been left alone, and new entries are not being saved. Restore a backup in Settings.",
                      systemImage: "exclamationmark.triangle")
                    .font(.subheadline)
                    .foregroundStyle(.orange)
            }
        }
    }
}

// MARK: - Shared pieces

/// Chip row for switching kids. Hidden entirely when there is only one.
struct KidPicker: View {
    @EnvironmentObject private var store: Store

    var body: some View {
        if store.kids.count > 1 {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(store.kids) { kid in
                        let selected = kid.id == store.activeKid.id
                        Button {
                            store.select(kid: kid)
                        } label: {
                            Text("\(kid.emoji) \(kid.name)")
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 14)
                                .padding(.vertical, 7)
                                .background(selected ? Color.accentColor : Color(.secondarySystemBackground),
                                            in: Capsule())
                                .foregroundStyle(selected ? Color.white : Color.secondary)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal)
            }
        }
    }
}

struct BalanceHeader: View {
    @EnvironmentObject private var store: Store
    var compact = false

    private var monthStart: Date {
        Calendar.current.date(from: Calendar.current.dateComponents([.year, .month], from: Date())) ?? Date()
    }

    var body: some View {
        VStack(spacing: compact ? 2 : 6) {
            KidPicker()
                .padding(.bottom, compact ? 4 : 8)

            Text(Format.mb(store.balance))
                .font(.system(size: compact ? 36 : 54, weight: .heavy, design: .rounded).monospacedDigit())
                .foregroundStyle(store.balance < 0 ? Color.red : Color.primary)

            Text("MILLS BUCKS")
                .font(.caption2.weight(.bold))
                .tracking(1.6)
                .foregroundStyle(.secondary)

            Text("\(Format.usd(store.balance, rate: store.rate)) value")
                .font(compact ? .subheadline : .headline)
                .foregroundStyle(.secondary)

            if !compact {
                HStack(spacing: 8) {
                    StatTile(value: "+" + Format.mb(store.total(.earn, since: monthStart)),
                             label: "earned this month")
                    StatTile(value: "−" + Format.mb(store.total(.spend, since: monthStart)),
                             label: "spent this month")
                    StatTile(value: Format.mb(store.lifetimeEarned),
                             label: "earned all time")
                }
                .padding(.top, 10)
                .padding(.horizontal)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, compact ? 10 : 14)
    }
}

struct StatTile: View {
    let value: String
    let label: String

    var body: some View {
        VStack(spacing: 2) {
            Text(value)
                .font(.system(.subheadline, design: .rounded).weight(.bold).monospacedDigit())
            Text(label)
                .font(.system(size: 10.5))
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .padding(.horizontal, 4)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

/// A catalog rule shown as a tappable row.
struct RuleRow: View {
    @EnvironmentObject private var store: Store
    let rule: Rule
    let kind: EntryKind

    private var capUse: CapUse? {
        kind == .earn ? store.capUse(for: rule) : nil
    }

    private var atLimit: Bool { capUse?.isAtLimit == true }

    /// "$2.25", or "$2.25 · 2 of 3 left today" once the rule has a cap.
    private var subtitle: String {
        let money = Format.usd(rule.amount, rate: store.rate)
        guard let use = capUse else { return money }
        return use.isAtLimit
            ? "\(money) · limit reached \(use.label)"
            : "\(money) · \(use.left) of \(use.limit) left \(use.label)"
    }

    var body: some View {
        HStack(spacing: 12) {
            Text(rule.emoji).font(.title2).frame(width: 32)
            VStack(alignment: .leading, spacing: 1) {
                Text(rule.title)
                    .font(.body.weight(.medium))
                    .foregroundStyle(Color.primary)
                    .lineLimit(1)
                Text(subtitle)
                    .font(.caption)
                    .foregroundStyle(atLimit ? Color.orange : Color.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            Text(Format.signedMB(rule.amount, kind: kind))
                .font(.system(.subheadline, design: .rounded).weight(.bold).monospacedDigit())
                .foregroundStyle(kind == .earn ? Color.accentColor : Color.orange)
        }
        .opacity(atLimit ? 0.55 : 1)
        .contentShape(Rectangle())
    }
}

/// A ledger line.
struct EntryRow: View {
    let entry: LedgerEntry

    var body: some View {
        HStack(spacing: 12) {
            Text(entry.emoji).font(.title2).frame(width: 32)
            VStack(alignment: .leading, spacing: 1) {
                Text(entry.title)
                    .font(.body.weight(.medium))
                    .foregroundStyle(Color.primary)
                    .lineLimit(1)
                Text(subtitle)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            Text(Format.signedMB(entry.amount, kind: entry.kind))
                .font(.system(.subheadline, design: .rounded).weight(.bold).monospacedDigit())
                .foregroundStyle(entry.kind == .earn ? Color.accentColor : Color.orange)
        }
        .contentShape(Rectangle())
    }

    private var subtitle: String {
        var parts = [Format.dayLabel(entry.date), Format.time(entry.date)]
        if !entry.note.isEmpty { parts.append(entry.note) }
        return parts.joined(separator: " · ")
    }
}
