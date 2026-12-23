/** Usage: tsx tests/screenshot.ts <outDir> name=query [name=query…]. Real Chrome, real GPU, all views in parallel. */
import { chromium } from "playwright";
const [out, ...shots] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu"] });
await Promise.all(shots.map(async (shot) => {
  const cut = shot.indexOf("="), name = shot.slice(0, cut), query = shot.slice(cut + 1), isPhone = name.startsWith("phone");
  const page = await browser.newPage({ viewport: name.startsWith("phone-wide") ? { width: 844, height: 390 } : isPhone ? { width: 390, height: 844 } : { width: 1500, height: 900 }, deviceScaleFactor: isPhone ? 2 : 1, hasTouch: isPhone, isMobile: isPhone });
  page.on("console", (m) => { if (/error|warning/.test(m.type())) console.log(name, m.type(), m.text().slice(0, 600)); });
  page.on("pageerror", (e) => console.log(name, "PAGEERROR", e.message));
  await page.goto(`${process.env.BASE ?? "http://localhost:5187/"}?${query}`);
  try { await page.waitForFunction("window.voxelMap?.isSettled()", undefined, { timeout: 40000 }); } catch { console.log(name, "never settled:", await page.textContent("#loading")); }
  await page.waitForTimeout(1500);
  console.log(name, await page.evaluate("({faces: voxelMap.countVisibleFaces(), ms: voxelMap.readFrameMs().toFixed(1)})"));
  await page.screenshot({ path: `${out}/${name}.png` });
}));
await browser.close();
