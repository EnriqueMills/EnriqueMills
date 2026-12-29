import { chromium, devices } from "/opt/node22/lib/node_modules/playwright/index.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "web");
const TYPES = { ".html":"text/html", ".js":"text/javascript", ".json":"application/json",
                ".webmanifest":"application/manifest+json", ".png":"image/png" };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("nf"); }
  res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(8099, r));
const URL_ = "http://127.0.0.1:8099/index.html";

const results = [];
function check(name, actual, expected) {
  const ok = String(actual) === String(expected);
  results.push({ name, ok, actual, expected });
  console.log((ok ? "  PASS " : "  FAIL ") + name + "  got=" + JSON.stringify(actual) + (ok ? "" : " want=" + JSON.stringify(expected)));
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["iPhone 13"], isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => errors.push("pageerror: " + e.message));
// claude.ai's viewer ignores native dialogs, so opening one anywhere is a bug
page.on("dialog", d => { errors.push("native dialog: " + d.message()); d.dismiss(); });
const FONT_HOST = /fonts\.(googleapis|gstatic)\.com/;
let fontBlocked = false;
page.on("requestfailed", r => { if (FONT_HOST.test(r.url())) fontBlocked = true; });
page.on("console", m => {
  if (m.type() !== "error") return;
  // network errors carry no URL in the console text, so drop resource-load failures
  // only when a font request is known to have failed in this sandbox
  if (fontBlocked && /Failed to load resource/.test(m.text())) return;
  errors.push("console.error: " + m.text());
});

const bal = () => page.locator("#bal .num").innerText();
const usd = () => page.locator("#bal .usd").innerText();
const goTab = async t => { await page.click(`[data-act="tab"][data-id="${t}"]`); await page.waitForTimeout(120); };
const sheetGone = async () => page.waitForFunction(() => !document.getElementById("sheet").classList.contains("on"));

await page.goto(URL_, { waitUntil: "networkidle" });

console.log("\n-- initial state --");
check("starts at zero MB", await bal(), "0");
check("starts at $0.00", await usd(), "$0.00 value");
check("five tabs rendered", await page.locator(".tab").count(), 5);
check("kid chips hidden for one kid", await page.locator("#kidrow").isVisible(), false);

console.log("\n-- earn: storybook = 1 MB --");
await goTab("earn");
await page.click('[data-act="earn"][data-id="r_story"]');
await page.waitForSelector(".sheet.on");
check("sheet shows per-unit value and cap", await page.locator(".sheet .sub").innerText(), "1 Mills Bucks · $2.25 each · 2 a day");
await page.click("#confirm");
await sheetGone();
check("balance after storybook", await bal(), "1");
check("dollars after storybook", await usd(), "$2.25 value");

console.log("\n-- earn: A on a test x2 = 8 MB --");
await page.click('[data-act="earn"][data-id="a_test_a"]');
await page.waitForSelector(".sheet.on");
await page.click('[data-q="1"]');
check("stepper reads 2", await page.locator("#q").innerText(), "2");
check("preview totals 8 MB", await page.locator("#prev").innerText().then(t => t.replace(/\s+/g," ").toUpperCase()), "ADDING +8 MB · $18.00");
await page.fill("#note", "science unit 3");
await page.click("#confirm");
await sheetGone();
check("balance is 9", await bal(), "9");
check("dollars is $20.25", await usd(), "$20.25 value");

console.log("\n-- fractional: A on an assignment = 1.5 --");
await page.click('[data-act="earn"][data-id="a_assign_a"]');
await page.waitForSelector(".sheet.on");
await page.click("#confirm");
await sheetGone();
check("fraction adds correctly", await bal(), "10.5");
check("fraction converts correctly", await usd(), "$23.63 value");

console.log("\n-- championship = 100 --");
await page.click('[data-act="earn"][data-id="s_championship"]');
await page.waitForSelector(".sheet.on");
await page.click("#confirm");
await sheetGone();
check("championship balance", await bal(), "110.5");
check("championship dollars", await usd(), "$248.63 value");

console.log("\n-- search --");
await page.fill("#earnsearch", "soccer");
await page.waitForTimeout(150);
check("no match shows empty state", await page.locator(".empty").count(), 1);
await page.fill("#earnsearch", "read");
await page.waitForTimeout(150);
check("search 'read' finds rules", await page.locator('[data-act="earn"]').count() > 0, "true");

console.log("\n-- spend --");
await goTab("spend");
await page.click('[data-act="spend"][data-id="p_bigtoy"]');
await page.waitForSelector(".sheet.on");
await page.click("#confirm");
await sheetGone();
check("balance after 22 MB spend", await bal(), "88.5");

console.log("\n-- overdraft warning --");
await page.click('[data-act="spend"][data-id="p_dayout"]');
await page.waitForSelector(".sheet.on");
for (let i = 0; i < 3; i++) await page.click('[data-q="1"]'); // 30 x 4 = 120 > 88.5
check("overdraft warns", await page.locator("#warn .warn").count(), 1);
await page.click('[data-act="closesheet"]');
await sheetGone();
check("cancel changed nothing", await bal(), "88.5");

console.log("\n-- custom entry --");
await goTab("home");
await page.click('[data-act="custom"][data-kind="earn"]');
await page.waitForSelector(".sheet.on");
await page.fill("#ctitle", "Helped a neighbour");
await page.fill("#camt", "2.5");
await page.click("#confirm");
await sheetGone();
check("custom earn applied", await bal(), "91");

console.log("\n-- history --");
await goTab("history");
check("six entries listed", await page.locator('[data-act="entry"]').count(), 6);
await page.click('[data-act="filter"][data-id="spend"]');
await page.waitForTimeout(100);
check("spend filter shows one", await page.locator('[data-act="entry"]').count(), 1);
await page.click('[data-act="filter"][data-id="all"]');
await page.waitForTimeout(100);

console.log("\n-- delete + undo --");
await page.click('[data-act="entry"] >> nth=0');
await page.waitForSelector(".sheet.on");
await page.click("#del");
await sheetGone();
check("delete removed 2.5", await bal(), "88.5");
await page.click("#toastact");
await page.waitForTimeout(150);
check("undo restored it", await bal(), "91");

console.log("\n-- persistence across reload --");
await page.reload({ waitUntil: "networkidle" });
check("balance survived reload", await bal(), "91");
check("entries survived reload", await page.evaluate(() => JSON.parse(localStorage.getItem("millsbucks.v1")).entries.length), 6);

console.log("\n-- rate change --");
await goTab("settings");
await page.fill("#rate", "3");
await page.dispatchEvent("#rate", "change");
await page.waitForTimeout(150);
check("dollars recompute at $3", await usd(), "$273.00 value");
await page.fill("#rate", "2.25");
await page.dispatchEvent("#rate", "change");
await page.waitForTimeout(150);

console.log("\n-- second kid isolation --");
await page.click('[data-act="addkid"]');
await page.waitForSelector(".sheet.on");
await page.fill("#kname", "Sam");
await page.click("#ksave");
await sheetGone();
check("new kid starts at zero", await bal(), "0");
check("kid chips now visible", await page.locator("#kidrow").isVisible(), true);
check("two kid chips", await page.locator('[data-act="kid"]').count(), 2);
await page.click('[data-act="kid"] >> nth=0');
await page.waitForTimeout(120);
check("switching back restores balance", await bal(), "91");

console.log("\n-- backup round trip --");
await goTab("settings");
const [download] = await Promise.all([
  page.waitForEvent("download"),
  page.click('[data-act="export"]'),
]);
let backup = "";
for await (const chunk of await download.createReadStream()) backup += chunk;
const parsed = JSON.parse(backup);
check("export carries every entry", parsed.entries.length, 6);
check("export carries both kids", parsed.kids.length, 2);
check("export filename is dated", /^mills-bucks-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()), "true");

await page.click('[data-act="reset"]');
await page.click("#cno");
check("cancelling an erase keeps everything", await bal(), "91");
await page.click('[data-act="reset"]');
await page.click("#cyes");
await page.waitForTimeout(250);
check("erase returns to zero", await bal(), "0");
check("erase clears the ledger", await page.evaluate(() => JSON.parse(localStorage.getItem("millsbucks.v1")).entries.length), 0);

// restore through the paste path, which is the only route on hosts that sandbox file pickers
await goTab("settings");
await page.click('[data-act="import"]');
await page.waitForSelector(".sheet.on");
await page.fill("#pastebkp", backup);
await page.click("#restorebkp");
check("restore says what it will replace", await page.locator(".sheet .sub").innerText(),
  "The backup has 6 entries for 2 kids. It replaces the 0 entries on this device now.");
await page.click("#cyes");
await sheetGone();
check("restore brings the balance back", await bal(), "91");
check("restore brings the ledger back", await page.evaluate(() => JSON.parse(localStorage.getItem("millsbucks.v1")).entries.length), 6);
await page.reload({ waitUntil: "networkidle" });
check("restored data survives reload", await bal(), "91");

console.log("\n-- malformed backup is refused --");
await goTab("settings");
await page.click('[data-act="import"]');
await page.waitForSelector(".sheet.on");
await page.fill("#pastebkp", '{"nope":true}');
await page.click("#restorebkp");
await page.waitForTimeout(250);
check("non-backup JSON is rejected in the page", await page.locator("#imperr").innerText(), "That is not a Mills Bucks backup. Nothing was changed.");
check("ledger untouched after a bad import", await bal(), "91");
await page.click('[data-act="closesheet"]');
await sheetGone();

console.log("\n-- service worker --");
const swOK = await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!r));
check("service worker registered", swOK, "true");

console.log("\n-- screenshots --");
await goTab("home");
await page.screenshot({ path: path.join(here, "..", "docs", "shot-home.png") });
await goTab("earn");
await page.screenshot({ path: path.join(here, "..", "docs", "shot-earn.png") });
await goTab("history");
await page.screenshot({ path: path.join(here, "..", "docs", "shot-history.png") });

// dark theme: the viewer's OS setting, which stamps nothing on the root element
const dark = await ctx.newPage();
await dark.emulateMedia({ colorScheme: "dark" });
await dark.goto(URL_, { waitUntil: "networkidle" });
await dark.screenshot({ path: path.join(here, "..", "docs", "shot-dark.png") });
const darkBg = await dark.evaluate(() => getComputedStyle(document.body).backgroundColor);
check("dark theme repaints the body ground", darkBg, "rgb(15, 21, 18)");
await dark.close();

console.log("\n-- daily caps (own profile, so the ledger above is untouched) --");
const capCtx = await browser.newContext({ ...devices["iPhone 13"], isMobile: true, hasTouch: true });
const cp = await capCtx.newPage();
cp.on("pageerror", e => errors.push("pageerror(caps): " + e.message));
cp.on("console", m => {
  if (m.type() !== "error") return;
  if (fontBlocked && /Failed to load resource/.test(m.text())) return;
  errors.push("console.error(caps): " + m.text());
});
const capBal = () => cp.locator("#bal .num").innerText();
const capSub = id => cp.locator(`[data-act="earn"][data-id="${id}"] .s`).innerText();
const capSheetGone = () => cp.waitForFunction(() => !document.getElementById("sheet").classList.contains("on"));
const capTab = async t => { await cp.click(`[data-act="tab"][data-id="${t}"]`); await cp.waitForTimeout(120); };
const logOnce = async id => {
  await cp.click(`[data-act="earn"][data-id="${id}"]`);
  await cp.waitForSelector(".sheet.on");
  await cp.click("#confirm");
  await capSheetGone();
};
await cp.goto(URL_, { waitUntil: "networkidle" });
await capTab("earn");

check("an unused cap shows the full allowance", await capSub("r_story"), "$2.25 \u00b7 2 of 2 left today");
await logOnce("r_story");
check("logging one decrements what is left", await capSub("r_story"), "$2.25 \u00b7 1 of 2 left today");
check("not flagged at-limit yet", await cp.locator('[data-act="earn"][data-id="r_story"].capped').count(), 0);

await cp.click('[data-act="earn"][data-id="r_story"]');
await cp.waitForSelector(".sheet.on");
check("sheet reports usage so far", await cp.locator("#capwarn").innerText(), "1 of 2 used today.");
check("at the cap the button is still plain Add", await cp.locator("#confirm").innerText(), "Add");
await cp.click("#confirm");
await capSheetGone();
check("balance after two storybooks", await capBal(), "2");
check("reaching the cap changes the row", await capSub("r_story"), "$2.25 \u00b7 limit reached today");
check("reaching the cap flags the row", await cp.locator('[data-act="earn"][data-id="r_story"].capped').count(), 1);

// let the sheet finish sliding out and drop the toast, then frame the rules
await cp.evaluate(() => document.getElementById("toast").classList.remove("on"));
await cp.locator('[data-act="earn"][data-id="r_story"]').scrollIntoViewIfNeeded();
await cp.waitForTimeout(500);
await cp.screenshot({ path: path.join(here, "..", "docs", "shot-caps.png") });

console.log("\n-- the cap is advisory, not a block --");
await cp.click('[data-act="earn"][data-id="r_story"]');
await cp.waitForSelector(".sheet.on");
check("going over warns", await cp.locator("#capwarn .warn").count(), 1);
check("going over relabels the button", await cp.locator("#confirm").innerText(), "Add over limit");
await cp.click('[data-act="closesheet"]');
await capSheetGone();
check("backing out of an override changes nothing", await capBal(), "2");
await logOnce("r_story");
check("an override is allowed and does pay", await capBal(), "3");

console.log("\n-- quantity counts against the cap, not taps --");
await cp.click('[data-act="earn"][data-id="a_practice"]');     // 1 MB, capped 2/day
await cp.waitForSelector(".sheet.on");
await cp.click('[data-q="1"]');                                 // qty 2, exactly the cap
check("qty 2 against a 2/day cap is not an override", await cp.locator("#confirm").innerText(), "Add");
await cp.click("#confirm");
await capSheetGone();
check("balance after one 2x entry", await capBal(), "5");
check("one 2x entry consumes the whole cap", await capSub("a_practice"), "$2.25 \u00b7 limit reached today");

console.log("\n-- weekly rules are capped by the week --");
check("a weekly cap says this week", await capSub("h_chores"), "$4.50 \u00b7 1 of 1 left this week");
await logOnce("h_chores");
check("weekly cap reached", await capSub("h_chores"), "$4.50 \u00b7 limit reached this week");

console.log("\n-- caps are per kid --");
await capTab("settings");
await cp.click('[data-act="addkid"]');
await cp.waitForSelector(".sheet.on");
await cp.fill("#kname", "Sam");
await cp.click("#ksave");
await capSheetGone();
await capTab("earn");
check("a second kid starts with a full allowance", await capSub("r_story"), "$2.25 \u00b7 2 of 2 left today");

console.log("\n-- v1 data is migrated once --");
await cp.evaluate(() => {
  const s = JSON.parse(localStorage.getItem("millsbucks.v1"));
  s.v = 1;
  s.earnRules.forEach(r => { delete r.cap; });
  localStorage.setItem("millsbucks.v1", JSON.stringify(s));
});
await cp.reload({ waitUntil: "networkidle" });
const migrated = await cp.evaluate(() => {
  const s = JSON.parse(localStorage.getItem("millsbucks.v1"));
  const story = s.earnRules.find(r => r.id === "r_story");
  return { v: s.v, times: story.cap && story.cap.times, per: story.cap && story.cap.per };
});
check("migration stamps the new data version", migrated.v, 2);
check("migration restores the storybook cap", migrated.times, 2);
check("migration keeps the period", migrated.per, "day");

await cp.evaluate(() => {
  const s = JSON.parse(localStorage.getItem("millsbucks.v1"));
  delete s.earnRules.find(r => r.id === "r_story").cap;   // the user clears it
  localStorage.setItem("millsbucks.v1", JSON.stringify(s));
});
await cp.reload({ waitUntil: "networkidle" });
check("a cap the user cleared is not re-applied", await cp.evaluate(() =>
  !JSON.parse(localStorage.getItem("millsbucks.v1")).earnRules.find(r => r.id === "r_story").cap), "true");
await capTab("earn");
check("an uncapped rule shows no allowance", await capSub("r_story"), "$2.25");

console.log("\n-- a nonsense cap from a hand-edited backup is dropped --");
await cp.evaluate(() => {
  const s = JSON.parse(localStorage.getItem("millsbucks.v1"));
  s.earnRules.find(r => r.id === "r_chapter").cap = { times: 0, per: "fortnight" };
  localStorage.setItem("millsbucks.v1", JSON.stringify(s));
});
await cp.reload({ waitUntil: "networkidle" });
check("a zero-times cap is discarded", await cp.evaluate(() =>
  !JSON.parse(localStorage.getItem("millsbucks.v1")).earnRules.find(r => r.id === "r_chapter").cap), "true");

await capCtx.close();

// ---- each of these runs in its own profile, side by side ----
const fixture = n => fs.readFileSync(path.join(here, "fixtures", n + ".json"), "utf8");
const KEY = "millsbucks.v1";
async function profile(run, opts = {}) {
  const c = await browser.newContext({ ...devices["iPhone 13"], serviceWorkers: "block", ...opts });
  await c.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  const p = await c.newPage();
  p.on("pageerror", e => errors.push("pageerror: " + e.message));
  p.on("dialog", d => { errors.push("native dialog: " + d.message()); d.dismiss(); });
  const t = {
    p, tab: id => p.click(`[data-act="tab"][data-id="${id}"]`),
    bal: () => p.locator("#bal .num").innerText(),
    sub: id => p.locator(`[data-act="earn"][data-id="${id}"] .s`).innerText(),
    stored: () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY),
    closed: () => p.waitForFunction(() => !document.getElementById("sheet").classList.contains("on")),
    async log(id) { await p.click(`[data-act="earn"][data-id="${id}"]`); await p.click("#confirm"); await t.closed(); },
    async paste(text) { await t.tab("settings"); await p.click('[data-act="import"]'); await p.fill("#pastebkp", text); await p.click("#restorebkp"); }
  };
  try { await run(t); } finally { await c.close(); }
}

console.log("\n-- damaged data, odd backups, midnight, removing a kid --");
await Promise.all([
  profile(async t => {
    await t.p.goto(URL_); await t.tab("earn"); await t.log("s_championship");
    const cut = await t.p.evaluate(k => { const r = localStorage.getItem(k).slice(0, -1); localStorage.setItem(k, r); return r; }, KEY);
    await t.p.reload();
    const kept = () => t.p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("millsbucks.damaged.")).map(k => localStorage.getItem(k)));
    check("damaged history is kept exactly", (await kept())[0] === cut, "true");
    check("damaged history is announced on Home", await t.p.locator("#damaged").count(), 1);
    await t.p.click('#damaged [data-act="damaged"]');
    check("the kept copy can be read in the app", (await t.p.inputValue("#dmg")) === cut, "true");
    await t.p.click("#deldmg"); await t.p.click("#cyes"); await t.closed();
    check("the kept copy can be deleted", (await kept()).length, 0);
    check("the notice goes with it", await t.p.locator("#damaged").count(), 0);
  }),
  profile(async t => {
    await t.p.goto(URL_);
    // no room for a second copy: the only one must not be overwritten
    await t.p.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k.startsWith("millsbucks.damaged.")) throw new Error("quota"); return set.call(this, k, v); };
    });
    await t.p.evaluate(k => localStorage.setItem(k, '{"kids":[tru'), KEY);
    await t.p.reload(); await t.tab("earn"); await t.log("r_story");
    check("history that cannot be copied is left alone", await t.p.evaluate(k => localStorage.getItem(k), KEY), '{"kids":[tru');
    await t.paste(fixture("web-backup")); await t.p.click("#cyes"); await t.closed();
    check("a restore starts saving again", (await t.stored()).entries.length, 3);
  }),
  profile(async t => {
    await t.p.goto(URL_); await t.tab("earn"); await t.log("s_championship");
    for (const [name, text] of [
      ["no kids", '{"kids":[],"entries":[]}'], ["a null kid", '{"kids":[null],"entries":[]}'],
      ["entries for nobody", '{"kids":[{"id":"a"}],"entries":[{"kid":"z","ts":1,"kind":"earn","amount":5}]}'], ["half a file", fixture("web-backup").slice(0, 300)]
    ]) {
      await t.paste(text);
      check("refused: " + name, /Nothing was changed/.test(await t.p.locator("#imperr").innerText()), "true");
      await t.p.click('[data-act="closesheet"]'); await t.closed();
    }
    check("refused backups change nothing", await t.bal(), "100");
    const mixed = JSON.parse(fixture("web-backup"));
    mixed.entries[0].amount = "8"; mixed.entries.push({ kid: "k3x9ab12cd34", ts: 1, kind: "earn", amount: "lots" });
    await t.paste(JSON.stringify(mixed));
    check("unreadable items are declared before replacing", /1 item in it cannot be read/.test(await t.p.locator(".sheet .sub").innerText()), "true");
    await t.p.click("#cno");
    check("Cancel returns to the pasted text", (await t.p.inputValue("#pastebkp")).length > 100, "true");
    await t.p.click("#restorebkp"); await t.p.click("#cyes"); await t.closed();
    check("text amounts add up as numbers", await t.bal(), "6");
  }),
  profile(async t => {
    await t.p.goto(URL_); await t.paste(fixture("ios-backup")); await t.p.click("#cyes"); await t.closed();
    check("an iOS backup restores its balance", await t.bal(), "6");
    const s = await t.stored();
    check("an iOS backup keeps dates, quantity and limits",
      [new Date(s.entries[0].ts).toISOString(), s.entries[0].qty, s.earnRules[0].cap.times, s.earnRules[0].category].join(), "2026-12-01T18:30:00.000Z,2,2,academics");
    await t.p.click('[data-act="kid"] >> nth=1');
    check("an iOS backup keeps the second kid", await t.bal(), "1.5");
  }),
  profile(async t => {
    const evil = JSON.parse(fixture("web-backup")), x = '"><img src=x onerror=window.PWNED=1>';
    evil.kids[0].id = evil.activeKid = evil.entries[0].kid = evil.entries[1].kid = x;
    evil.earnRules[0].id = evil.entries[0].id = evil.categories[0].id = evil.categories[0].emoji = evil.earnRules[0].category = x;
    await t.p.goto(URL_); await t.paste(JSON.stringify(evil)); await t.p.click("#cyes"); await t.closed();
    for (const id of ["home", "earn", "spend", "history", "settings"]) await t.tab(id);
    await t.p.click('[data-act="editrules"][data-id="earn"]'); await t.p.click('.sheet [data-act="editrule"] >> nth=0');
    await t.p.waitForTimeout(200);
    check("markup in a backup does not run", await t.p.evaluate(() => !window.PWNED), "true");
    check("a renamed id still matches its entries", await t.bal(), "6");
  }),
  profile(async t => {
    await t.p.clock.install({ time: new Date("2026-12-28T20:00:00") });
    await t.p.goto(URL_); await t.tab("earn"); await t.log("r_story"); await t.log("r_story");
    check("limit reached in the evening", await t.sub("r_story"), "$2.25 \u00b7 limit reached today");
    await t.p.click('[data-act="earn"][data-id="r_story"]');
    await t.p.clock.fastForward("12:00:00");
    check("the list resets overnight without a tap", await t.sub("r_story"), "$2.25 \u00b7 2 of 2 left today");
    check("a sheet left open resets too", await t.p.locator("#confirm").innerText(), "Add");
  }),
  profile(async t => {
    await t.p.goto(URL_); await t.paste(fixture("web-backup")); await t.p.click("#cyes"); await t.closed();
    await t.p.click('[data-act="editkid"] >> nth=1'); await t.p.click("#kdel");
    check("removing a kid says what goes", await t.p.locator(".sheet .sub").innerText(), "This also deletes Ben\u2019s 1 entry. It cannot be undone.");
    await t.p.click("#cyes"); await t.closed();
    const s = await t.stored();
    check("removing a kid removes only theirs", s.kids.length + "," + s.entries.length, "1,2");
  })
]);

check("no JS errors", errors.length ? errors.join(" | ") : 0, 0);
if (fontBlocked) console.log("  note: fonts.googleapis.com unreachable in this sandbox; rendered with fallback stack");
const stacks = await page.evaluate(() => {
  const cs = getComputedStyle(document.body);
  const num = getComputedStyle(document.querySelector("#bal .num"));
  return { ui: cs.fontFamily, display: num.fontFamily };
});
check("body font declares a real fallback", /Public Sans/.test(stacks.ui) && /(-apple-system|Helvetica|Arial)/.test(stacks.ui), "true");
check("balance font declares a real fallback", /Bodoni Moda/.test(stacks.display) && /(Georgia|serif)/.test(stacks.display), "true");

await browser.close();
server.close();

const failed = results.filter(r => !r.ok);
console.log("\n================ " + (results.length - failed.length) + "/" + results.length + " checks passed ================");
if (failed.length) { failed.forEach(f => console.log("FAILED: " + f.name)); process.exit(1); }
