// Text-selection capture at phone size (375x812, touch): the button stays
// above the selection, inside the viewport, and the box fits. Runs in the
// Playwright container via scripts/test.sh.
import { check, finish, fatal, loginCookie, apiCall, launch, readAsset, setupProject, BASE } from "../lib/browser.mjs";

(async () => {
  const cookieHdr = await loginCookie();
  const html = await readAsset("2-storyboard-v1.html");
  const { proj, del, uploadVersion } = await setupProject(cookieHdr, "Selection mobile " + Date.now(), { only: ["html"] });
  await uploadVersion(del.html.id, html, "board.html", "text/html");

  const browser = await launch();
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })).newPage();
  try {
    await page.goto(`${BASE}/s/${proj.shareToken}`);
    await page.waitForSelector(".sidebar-footer");
    await page.waitForTimeout(1500);
    const frame = page.frames().find((f) => f !== page.mainFrame() && f.url().includes("/file"));
    const h3 = frame.locator("h3").first();
    await h3.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const box = await h3.boundingBox();
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    const btn = frame.locator(".roughcut-sel-btn").first();
    await btn.waitFor({ state: "visible", timeout: 5000 });
    const b = await btn.boundingBox();
    check("mobile: button above selection", b.y + b.height <= box.y + 2, JSON.stringify({ b, box }));
    check("mobile: button in viewport", b.y >= 0 && b.y + b.height <= 812, JSON.stringify(b));
    await btn.click();
    await page.waitForSelector(".comment-box", { timeout: 5000 });
    const cb = await page.locator(".comment-box").boundingBox();
    check("mobile: comment box fits viewport", cb.y >= 0 && cb.y + cb.height <= 812, JSON.stringify(cb));
    await page.locator(".comment-box input").fill("Client");
    await page.locator(".comment-box textarea").fill("mobile selection works");
    await page.locator(".comment-box button.primary").click();
    await page.waitForSelector(".comment-card", { timeout: 5000 });
    await page.waitForSelector(".sel-hl:not(.pending)", { timeout: 5000 });
    check("mobile: posted and highlighted", true);
  } catch (e) {
    fatal(e);
  } finally {
    await browser.close();
    await apiCall("DELETE", `/api/projects/${proj.id}`, { cookie: cookieHdr });
  }
  finish();
})();
