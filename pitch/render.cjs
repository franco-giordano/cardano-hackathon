// Renders yapa-pitch.html to a PDF of 1280 x 720 px pages, and optionally a PNG per page.
// Usage: node render.cjs [out.pdf] [--png]
// Needs playwright-core and an installed Chrome (set CHROME to its path if it is elsewhere).
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright-core");

const out = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "pitch.pdf";
const png = process.argv.includes("--png");
const chrome = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";

(async () => {
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(pathToFileURL(path.join(__dirname, "yapa-pitch.html")).href, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.$$eval(".slide", (slides) =>
    slides.map((s, i) => [i + 1, s.scrollHeight - s.clientHeight]).filter(([, d]) => d > 0));
  if (overflow.length) console.warn("Slides whose content overflows (page, px):", JSON.stringify(overflow));
  await page.pdf({ path: out, width: "1280px", height: "720px", printBackground: true });
  if (png) {
    const slides = await page.$$(".slide");
    for (let i = 0; i < slides.length; i++) {
      await slides[i].screenshot({ path: `page-${String(i + 1).padStart(2, "0")}.png` });
    }
  }
  await browser.close();
  console.log("Wrote", out);
})().catch((e) => { console.error(e); process.exit(1); });
