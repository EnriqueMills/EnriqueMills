# Mills Bucks

A reward tracker for kids. One Mills Buck is worth **$2.25** by default; the rate is
editable in the app.

There are two builds of the same app from the same scoring data:

| | `web/` | `ios/` |
|---|---|---|
| Gets on your iPhone | Add to Home Screen, ~30 seconds | Build in Xcode on a Mac |
| Needs a Mac | No | Yes |
| Needs an Apple Developer account | No | Free account works, re-sign every 7 days |
| Works offline | Yes (service worker) | Yes |
| Verified | 98 automated UI checks pass | Storage code tested in CI; the **screens have never been run** — see Status |

Both store data **only on the device**. Nothing you log is uploaded and there is no
account. The web app loads its two typefaces from Google Fonts, which is its only
request to another site.

## Status, honestly

The web app is tested: 98 end-to-end checks drive a real browser at iPhone
viewport size and assert the arithmetic, persistence, multi-kid isolation, undo,
both colour themes, the backup round trip, and the daily/weekly limits
(including the one-shot migration that adds them to an existing install), damaged
storage, refused and iOS backups, and the reset at midnight. Run them with
`node tools/test_web.mjs`.

The iOS app **compiles, but its screens have never been run.** It was written on Linux, where
no Swift toolchain or Xcode exists, so for a while nothing had type-checked it at
all. `.github/workflows/ios-build.yml` now builds it on a GitHub-hosted macOS
runner on every push touching `MillsBucks/ios`, and it comes back clean:

- Xcode 26.6, iPhoneSimulator 26.5 SDK, `-target …-ios16.0-simulator`
- both the arm64 and x86_64 simulator slices
- 13 Swift files compiled, linked, `lipo`'d, bundle validated
- `** BUILD SUCCEEDED **`, zero errors

Hold that result at its actual weight. It proves the code is syntactically and
type-correct and that the generated `.xcodeproj` is sound. CI also runs the storage
code on the Mac (`tools/store_checks`): saving, damaged files, backups from both apps,
limits and midnight. **Nothing has exercised the screens**: no one has launched this
app or tapped a button.

The first person to run it in a simulator should expect runtime problems the
compiler cannot see — layout, navigation, a sheet that does not dismiss.

## Install the web app on your iPhone

A hosted copy is published at
<https://claude.ai/code/artifact/5d402edd-2862-42f0-97f9-26f3a9336769> (private to
the account that published it). It is the same app built by
`tools/build_artifact.py`, minus the service worker and manifest, which a
single hosted page has nothing to point at.

To install your own copy:

1. Host `web/` anywhere that serves HTTPS (GitHub Pages, Netlify, a Raspberry Pi).
2. Open it in **Safari**.
3. Tap **Share** → **Add to Home Screen** → **Add**.

Self-hosting is what gets you the real thing: your own icon on the Home Screen,
a proper app name, and offline support through the service worker.

It then launches full-screen with its own icon, no browser chrome, and works
offline. Data lives in Safari's storage for that site, so:

- **Do not** use "Clear History and Website Data" without exporting a backup first.
- Settings → Export backup writes a JSON file you can restore on another phone.

Export adapts to where the page is running: a normal host downloads the file, a
sandboxed host that blocks file saves shows the backup as copyable text instead.
Import takes either a file or pasted text, says what it is about to replace, and
refuses a backup it cannot read without touching what is there. Each app can restore
the other's backups.

If the saved data itself is ever damaged, the app starts fresh but keeps an exact copy
of the damaged data and says so on the Home screen.

## Build the iOS app

Requires a Mac with Xcode 14 or newer.

```sh
open ios/MillsBucks.xcodeproj
```

Then: select your iPhone as the run destination → **Signing & Capabilities** →
pick your Apple ID under Team → change the bundle identifier from
`com.millsbucks.tracker` to something unique (e.g. `com.yourname.millsbucks`) →
press ⌘R.

With a free Apple ID the app is signed for 7 days and then needs re-running from
Xcode. A paid Developer Program membership ($99/yr) extends that to a year.

Deployment target is iOS 16.0.

## Changing what things are worth

Two ways, and they do different things:

**In the app** (Settings → Reward catalog) — changes that device only. This is the
normal way; add a rule, retune a value, delete what you don't use.

**In the repo** (`scoring.json`) — changes the *starter* catalog that a fresh
install begins with. After editing, run:

```sh
python3 tools/gen_catalog.py
```

which rewrites `ios/MillsBucks/Catalog.swift` and the inlined catalog in
`web/index.html` so both stay in sync. Existing installs keep their own catalog.

## Starter scoring

The values you specified are the anchors: a short storybook is 1, an A on an
assignment is 1.5, an A on a test is 4, a soccer championship is 100. Everything
else is extrapolated from those and is meant to be retuned.

### Earning

#### 📚 Reading

| Activity | Mills Bucks | Value | Limit |
|---|--:|--:|--:|
| 📖 Read a short storybook | 1 | $2.25 | 2 / day |
| 🗣️ Read aloud 20 minutes | 1 | $2.25 | 2 / day |
| 📗 Read a chapter book chapter | 1.5 | $3.38 | 3 / day |
| 🏁 Finish a chapter book | 5 | $11.25 | 1 / day |
| ✍️ Write a book report | 3 | $6.75 | 1 / day |

#### 🎓 School

| Activity | Mills Bucks | Value | Limit |
|---|--:|--:|--:|
| 🅰️ A on an assignment | 1.5 | $3.38 | 4 / day |
| 🅱️ B on an assignment | 0.75 | $1.69 | 4 / day |
| 📝 A on a test | 4 | $9.00 | 2 / day |
| 📄 B on a test | 2 | $4.50 | 2 / day |
| ✅ Homework all week, no nagging | 3 | $6.75 | 1 / week |
| ✏️ Study/math practice 20 min | 1 | $2.25 | 2 / day |
| 🌟 A on report card (per subject) | 10 | $22.50 | 8 / day |
| 📅 Perfect attendance (term) | 8 | $18.00 | 1 / week |

#### ⚽ Sports & Activities

| Activity | Mills Bucks | Value | Limit |
|---|--:|--:|--:|
| 🏃 Attend practice | 0.5 | $1.12 | 2 / day |
| 🥅 Play a game | 1 | $2.25 | 3 / day |
| 💪 Win a game | 2 | $4.50 | 3 / day |
| 🏅 Game ball / team MVP | 10 | $22.50 | 1 / day |
| 🥈 Win a tournament | 25 | $56.25 | 1 / day |
| 🏆 Win a championship | 100 | $225.00 | 1 / day |

#### 🏡 Home & Character

| Activity | Mills Bucks | Value | Limit |
|---|--:|--:|--:|
| 🧹 Chores all week, no reminders | 2 | $4.50 | 1 / week |
| 🛏️ Room clean all week | 1.5 | $3.38 | 1 / week |
| 🤝 Helped without being asked | 1 | $2.25 | 3 / day |
| ❤️ Caught being kind | 1 | $2.25 | 3 / day |

### Spending

| Reward | Mills Bucks | Value |
|---|--:|--:|
| 💵 Cash out 1 Mills Buck | 1 | $2.25 |
| 💰 Cash out 5 Mills Bucks | 5 | $11.25 |
| 📱 30 min extra screen time | 1 | $2.25 |
| 🎮 1 hour extra screen time | 2 | $4.50 |
| 🍕 Pick dinner | 2 | $4.50 |
| 🎬 Pick movie night | 2 | $4.50 |
| 🌙 Stay up 30 min late | 2 | $4.50 |
| 🍦 Ice cream / treat run | 3 | $6.75 |
| 🎡 Park / arcade trip | 6 | $13.50 |
| 🧸 Small toy (~$20) | 9 | $20.25 |
| 🎁 Big toy / game (~$50) | 22 | $49.50 |
| 🌞 Day out, kid's choice | 30 | $67.50 |

### Daily and weekly limits

Every earning rule carries a limit: how many times it can be logged per day, or
per week for the four rules whose own wording is weekly ("Chores all week").
Without them one rule could be repeated all evening — five short storybooks paid
more than an A on a test, which made the cheapest action the best-paid one.

The limits are **advisory, not enforced**. Going over is allowed; the app warns,
relabels the button "Add over limit", and logs it. That is deliberate: the parent
holds the phone, real exceptions happen, and a hard block would just push them
into a Custom entry, which pays the same money with less of a record.

Quantity counts, not taps. Logging 2x at once uses two of the allowance.

Limits are per kid, and editable per rule in Settings -> Reward catalog; leave
the limit blank for no cap. Weeks run Monday to Sunday. There is no per-term
period, so the two term-scale rules (perfect attendance, report card) are capped
weekly and daily respectively and otherwise rely on your judgement.

### A note on the economics

At $2.25 a Mills Buck, the weekly-habit rules (chores 2, homework 3, room 1.5)
total about **$15/week, ~$60/month** before any test grades or reading. Report
cards add $22.50 per A. A championship is $225.

The six rules a kid can trigger at will, if he maxes every one of them in a
single day, now cap out at **$37.12/day** — and that is a day with two
storybooks, two read-alouds, three chapters, study practice, three unprompted
helps and three acts of kindness in it. Before the limits there was no ceiling
at all.

That is still a real budget, and it is the one part of this worth watching: the
catalog as written is generous enough that a good month could cost more than you
intend. If that is not what you want, the lever is the rate, not the rules —
dropping to $1.00 per Mills Buck keeps every relative value intact (a test is
still worth 4x a storybook) while cutting the bill by 56%.

## Layout

```
scoring.json                 source of truth for the starter catalog
web/
  index.html                 the whole app: no build step, no dependencies
  manifest.webmanifest       Home Screen name, icon, standalone display
  sw.js                      offline cache
  icons/                     app icons, rendered from tools/icon.html
ios/
  MillsBucks.xcodeproj/      generated; regenerate with tools/gen_xcodeproj.py
  MillsBucks/*.swift         SwiftUI app, iOS 16+
build/                       derived; not committed
tools/
  gen_catalog.py             scoring.json -> Catalog.swift + web/index.html
  build_artifact.py          web/index.html -> the hosted single-page build
  gen_xcodeproj.py           rebuild the Xcode project after adding a .swift file
  validate_pbxproj.py        parse the project file, check every reference
  test_web.mjs               98 end-to-end checks against real Chromium
  store_checks/              runs the iOS storage code on a Mac, in CI
  fixtures/                  one backup from each app, used by both sets of checks
  render_icons.mjs           re-render the icons
docs/                        screenshots from the test run
```

## Running the checks

```sh
node tools/test_web.mjs           # web app, 98 assertions, needs Chromium
python3 tools/validate_pbxproj.py # Xcode project integrity
```

`test_web.mjs` serves `web/` on a local port and drives it with Playwright's
bundled Chromium at iPhone 13 viewport size. Google Fonts is unreachable from
some sandboxes; the run says so and asserts the fallback stacks instead of
failing.
