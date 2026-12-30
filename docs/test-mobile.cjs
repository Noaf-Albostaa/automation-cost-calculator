// اختبار موبايل 390x844 بثلاث حالات + PNG + PDF صفحة واحدة
// التشغيل: NODE_PATH=~/workspace/ai-website-agent/node_modules node docs/test-mobile.cjs
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

const root = path.join(__dirname, "..");
const url = "file://" + path.join(root, "public", "index.html");
const exe = process.env.CHROME_EXE ||
  path.join(process.env.HOME, ".cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell");

const cases = [
  { name: "small-clinic", sector: "عيادة", perDay: 20, minutes: 4, employees: 1, days: 26, hourly: 2, pct: 25, setup: 300, sub: 20,
    expect: { hours: "34.7", cost: "69.3 $", save: "-2.7 $", payback: "لا تعادل" } },
  { name: "medium-store", sector: "متجر", perDay: 60, minutes: 6, employees: 2, days: 26, hourly: 3, pct: 45, setup: 500, sub: 30,
    expect: { hours: "156.0", cost: "468 $", save: "180.6 $", payback: "2.8 شهر" } },
  { name: "large-services", sector: "شركة خدمات", perDay: 300, minutes: 8, employees: 6, days: 26, hourly: 5, pct: 55, setup: 5000, sub: 300,
    expect: { hours: "1,040.0", cost: "5,200 $", save: "2,560 $", payback: "2.0 شهر" } },
];

(async () => {
  const browser = await chromium.launch({ executablePath: exe });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error" && !m.text().includes("Failed to load resource")) errors.push("console: " + m.text()); });

  for (const c of cases) {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: c.sector, exact: true }).click();
    for (const [id, v] of Object.entries({ perDay: c.perDay, minutes: c.minutes, employees: c.employees, days: c.days, hourly: c.hourly, setup: c.setup, sub: c.sub })) {
      await page.fill("#" + id, String(v));
    }
    await page.evaluate(v => {
      const s = document.getElementById("pct");
      s.value = v; s.dispatchEvent(new Event("input", { bubbles: true }));
    }, c.pct);
    const got = {
      hours: await page.textContent("#kHoursM"),
      cost: await page.textContent("#kCostM"),
      save: await page.textContent("#kSaveM"),
      payback: await page.textContent("#kPayback"),
      wa: await page.getAttribute("#waBtn", "href"),
      overflow: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    };
    console.log(c.name, JSON.stringify(got));
    for (const k of ["hours", "cost", "save", "payback"]) {
      if (got[k].trim() !== c.expect[k]) throw new Error(`${c.name} ${k}: got "${got[k]}" expected "${c.expect[k]}"`);
    }
    if (!got.wa.startsWith("https://wa.me/963985323170?text=")) throw new Error(c.name + " bad WA link");
    if (got.overflow > 0) throw new Error(c.name + " horizontal overflow " + got.overflow);
    await page.screenshot({ path: path.join(__dirname, c.name + "-mobile.png"), fullPage: false });
  }

  // بطاقة PNG (على الحالة الأخيرة)
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#pngBtn")]);
  const pngPath = path.join(__dirname, "result-card.png");
  await download.saveAs(pngPath);
  console.log("PNG", pngPath, fs.statSync(pngPath).size, "bytes");

  // PDF عبر طباعة المتصفح
  await page.emulateMedia({ media: "print" });
  const pdfPath = path.join(__dirname, "report.pdf");
  await page.pdf({ path: pdfPath, format: "A4", printBackground: true });
  const pdf = fs.readFileSync(pdfPath).toString("latin1");
  const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
  console.log("PDF", pdfPath, fs.statSync(pdfPath).size, "bytes, pages=", pages);
  if (pages !== 1) throw new Error("PDF pages=" + pages);

  await page.emulateMedia({ media: "screen" });
  await page.goto(url);
  await page.screenshot({ path: path.join(__dirname, "home-mobile.png") });

  // ---- حالات حدّية (بوابة جودة) ----
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const set = async (obj) => {
    for (const [id, v] of Object.entries(obj)) await page.fill("#" + id, v === null ? "" : String(v));
  };
  const read = async () => ({
    hours: (await page.textContent("#kHoursM")).trim(),
    cost: (await page.textContent("#kCostM")).trim(),
    save: (await page.textContent("#kSaveM")).trim(),
    payback: (await page.textContent("#kPayback")).trim(),
    warn: (await page.textContent("#warn")).trim(),
    sens: (await page.textContent("#sensBody")).replace(/\s+/g, " ").trim(),
    overflow: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  });
  const edge = async (name, obj, check) => {
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await set(obj);
    const r = await read();
    console.log("EDGE", name, JSON.stringify(r).slice(0, 300));
    if (r.overflow > 0) throw new Error(name + " overflow");
    if (/NaN|undefined|Infinity/.test(JSON.stringify(r))) throw new Error(name + " NaN/undefined");
    check(r);
  };
  // صفر كامل
  await edge("zero", { perDay: 0, minutes: 0, hourly: 0, setup: null, sub: null }, r => {
    if (r.hours !== "0.0" || !r.warn.includes("صفر")) throw new Error("zero case");
  });
  // بلا كلفة ساعة: ساعات فقط
  await edge("no-hourly", { perDay: 60, minutes: 6, hourly: null, setup: 500, sub: 30 }, r => {
    if (r.hours !== "156.0" || r.cost !== "0 $" || !r.warn.includes("كلفة الساعة صفر")) throw new Error("no-hourly");
  });
  // بلا كلفة تركيب ولا اشتراك
  await edge("no-setup-sub", { perDay: 60, minutes: 6, hourly: 3, setup: null, sub: null }, r => {
    if (r.payback !== "أدخل كلفة تركيب" || r.save !== "210.6 $" || !r.warn.includes("سقف")) throw new Error("no-setup-sub");
  });
  // متطرف: حجم ضخم
  await edge("extreme", { perDay: 100000, minutes: 120, employees: 1, hourly: 100, setup: 1000000, sub: 10000 }, r => {
    if (!r.warn.includes("12 ساعة")) throw new Error("extreme should warn capacity");
  });
  // سالب يعامل صفراً مع تنبيه
  await edge("negative", { perDay: -50, minutes: 6, hourly: 3 }, r => {
    if (r.hours !== "0.0" || !r.warn.includes("سالبة")) throw new Error("negative");
  });
  // مراجعة بشرية دقيقة: 1560×45%×(6-1)/60=58.5 ساعة، صافي 58.5×3-30=145.5، تعادل 500/145.5=3.4
  // جدول الحساسية عند 45% يجب أن يطابق السيناريو المتوسط تماماً (58.5 ساعة، إجمالي 175.5، صافي 145.5، تعادل 3.4)
  // لا أن يتجاهل المراجعة فيعرض 70.2 ساعة / 210.6 $.
  await edge("review-1min", { perDay: 60, minutes: 6, employees: 2, days: 26, hourly: 3, setup: 500, sub: 30, review: 1 }, r => {
    if (r.save !== "145.5 $" || r.payback !== "3.4 شهر") throw new Error("review case got " + r.save + " " + r.payback);
    if (!r.sens.includes("45%58.5175.5 $145.5 $3.4 شهر")) throw new Error("sensitivity ignores review: " + r.sens);
    if (r.sens.includes("70.2")) throw new Error("sensitivity overstates saved hours: " + r.sens);
  });
  // سيناريوهات معكوسة الترتيب
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await set({ pctCons: 80, pctMid: 45, pctOpt: 10 });
  const inv = await read();
  console.log("EDGE inverted-scenarios warn:", inv.warn.slice(0, 120));
  if (!inv.warn.includes("ترتيب السيناريوهات")) throw new Error("inverted scenarios not warned");

  if (errors.length) throw new Error("browser errors:\n" + errors.join("\n"));
  console.log("ALL TESTS PASSED, no console/page errors");
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
