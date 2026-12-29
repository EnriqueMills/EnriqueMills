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

page.once("dialog", d => d.accept());          // "erase every kid, entry and rule?"
await page.click('[data-act="reset"]');
await page.waitForTimeout(250);
check("erase returns to zero", await bal(), "0");
check("erase clears the ledger", await page.evaluate(() => JSON.parse(localStorage.getItem("millsbucks.v1")).entries.length), 0);

// restore through the paste path, which is the only route on hosts that sandbox file pickers
await goTab("settings");
await page.click('[data-act="import"]');
await page.waitForSelector(".sheet.on");
await page.fill("#pastebkp", backup);
page.once("dialog", d => d.accept());          // "replace everything with the backup?"
await page.click("#restorebkp");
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
let alerted = "";
page.once("dialog", d => { alerted = d.message(); d.accept(); });
await page.click("#restorebkp");
await page.waitForTimeout(250);
check("non-backup JSON is rejected", /not a Mills Bucks backup/.test(alerted), "true");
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
