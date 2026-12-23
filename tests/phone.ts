/** Drives the page as a phone, upright and on its side: nothing overflows, targets are big enough, touch pans and pinches. */
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu"] });
async function checkPhone(width: number, height: number): Promise<void> {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), page: Page = await context.newPage(), size = `${width}x${height}`, problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message)); await page.goto(process.env.BASE ?? "http://localhost:5187/"); await page.waitForFunction("window.voxelMap?.isSettled()", undefined, { timeout: 40000 });
  const small = await page.$$eval("#tools button, #places button, #time", (all) => all.filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 44).map((e) => e.id || e.textContent)); assert.deepEqual(small, [], `${size}: targets under 44 px`);
  const tools = (await page.locator("#tools").boundingBox())!; assert.ok(tools.x >= 0 && tools.x + tools.width <= width && tools.y + tools.height <= height, `${size}: toolbar fits`);
  const inner = await page.$eval("#tools", (e) => e.scrollWidth - e.clientWidth); assert.ok(inner <= 0, `${size}: toolbar overflows by ${inner}px`);
  assert.equal(await page.evaluate("document.documentElement.scrollWidth"), width, `${size}: page scrolls sideways`);
  const read = () => page.evaluate("({x: voxelMap.iso.camera.position.x, zoom: voxelMap.iso.zoom})") as Promise<{ x: number; zoom: number }>, touch = await context.newCDPSession(page), cx = width / 2, cy = height / 2;
  const send = (type: "touchStart" | "touchMove" | "touchEnd", ...points: [number, number][]) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const start = await read(); await send("touchStart", [cx, cy]); await send("touchMove", [cx - 60, cy + 20]); await send("touchEnd"); assert.notEqual((await read()).x, start.x, `${size}: one finger pans`);
  await send("touchStart", [cx - 30, cy], [cx + 30, cy]); for (let d = 40; d <= 90; d += 10) await send("touchMove", [cx - d, cy], [cx + d, cy]); await send("touchEnd"); await page.waitForTimeout(1200); assert.ok((await read()).zoom > start.zoom * 1.8, `${size}: two fingers zoom`);
  await page.tap('[data-place="abenaquis"]'); await page.waitForTimeout(1200); const chip = (await page.locator('[data-place="abenaquis"]').boundingBox())!; assert.ok(chip.x >= 0 && chip.x + chip.width <= width, `${size}: chosen place is in view`);
  await page.tap("#about-open"); const close = (await page.locator("#about button").boundingBox())!; assert.ok(close.y + close.height <= height, `${size}: close button in view`); if (process.argv[2]) await page.screenshot({ path: `${process.argv[2]}/about-${size}.png` });
  await page.tap("#about button"); assert.equal(await page.isVisible("#about"), false); assert.deepEqual(problems, []); await context.close();
}
await Promise.all([checkPhone(390, 844), checkPhone(844, 390), checkPhone(320, 568)]);
console.log("phone ok"); await browser.close();
