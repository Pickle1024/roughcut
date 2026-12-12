// The complete editor-to-client loop in a real browser: editor builds the
// project over the API, the client comments (selection + timeline) in the UI
// and approves, the editor reopens in the UI and uploads v2, the client
// approves v2. Runs in the Playwright container via scripts/test.sh.
import { check, finish, clientToken, loginCookie, apiCall, launch, readAsset, setupProject, BASE, EDITOR_PASSWORD } from "../lib/browser.mjs";

const cookieHdr = await loginCookie();
const mdV1 = await readAsset("1-outline-v1.md");
const mdV2 = await readAsset("1-outline-v2.md");
const mp4 = await readAsset("3-film-v1.mp4");

const { proj, del, uploadVersion } = await setupProject(cookieHdr, "Full flow browser " + Date.now(), { only: ["text", "video"] });
const outlineV1 = await uploadVersion(del.text.id, mdV1, "1-outline-v1.md", "text/markdown");
const filmV1 = await uploadVersion(del.video.id, mp4, "3-film-v1.mp4", "video/mp4");

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
try {
  // --- client: selection comment on the outline -----------------------------
  await page.goto(`${BASE}/s/${proj.shareToken}`);
  await page.waitForSelector(".sidebar-footer");
  let frame;
  for (let i = 0; i < 40; i++) {
    frame = page.frames().find((f) => f !== page.mainFrame() && f.url().includes("/file"));
    if (frame) break;
    await page.waitForTimeout(250);
  }
  const h1 = frame.locator("h1").first();
  await h1.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const box = await h1.boundingBox();
  await page.mouse.move(box.x + 3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await frame.locator(".roughcut-sel-btn").first().click();
  await page.waitForSelector(".comment-box", { timeout: 5000 });
  await page.locator(".comment-box input").fill("Maya");
  await page.locator(".comment-box textarea").fill("headline reads a bit stiff");
  await page.locator(".comment-box button.primary").click();
  await page.waitForSelector('.comment-card:has-text("headline reads a bit stiff")', { timeout: 5000 });
  check("client selection comment posted", true);

  // --- client: timeline comment on the film ---------------------------------
  await page.locator(".tab", { hasText: "Film" }).click();
  await page.waitForTimeout(800);
  await page.evaluate(() => { const v = document.querySelector("video"); v.currentTime = 3; v.pause(); });
  await page.waitForTimeout(300);
  await page.locator("button", { hasText: "Comment at" }).click();
  await page.waitForTimeout(300);
  await page.locator(".comment-box textarea").fill("cut earlier");
  await page.locator(".comment-box button", { hasText: "Post" }).click();
  await page.waitForSelector('.comment-card:has-text("cut earlier")', { timeout: 5000 });
  check("client timeline comment posted", true);

  // --- client approves the outline ------------------------------------------
  await page.locator(".tab", { hasText: "Outline" }).click();
  await page.waitForTimeout(600);
  await page.locator("button", { hasText: "Approve this version" }).click();
  await page.waitForSelector(".approve-box");
  await page.locator(".approve-box input").fill("Maya");
  await page.locator(".approve-box button", { hasText: "Confirm" }).click();
  await page.waitForSelector(".approved-banner", { timeout: 5000 });
  check("client approved outline v1 in the UI", (await page.locator(".approved-banner").textContent()).includes("Approved by Maya"));

  // --- editor reopens in the UI, uploads v2 over the API ---------------------
  await page.goto(`${BASE}/`);
  await page.locator('.login-card input[type="password"]').fill(EDITOR_PASSWORD);
  await page.locator('.login-card button[type="submit"]').click();
  await page.waitForSelector(".workspace");
  await page.goto(`${BASE}/projects/${proj.id}`);
  await page.waitForSelector(".approved-banner");
  await page.locator(".approved-banner button", { hasText: "Reopen for comments" }).click();
  await page.waitForTimeout(800);
  check("editor reopened outline v1", (await page.locator(".approved-banner").count()) === 0);
  const outlineV2 = await uploadVersion(del.text.id, mdV2, "1-outline-v2.md", "text/markdown");
  check("editor uploaded outline v2", outlineV2.number === 2);

  // --- client: banner gone on the new latest, comments still possible --------
  await page.goto(`${BASE}/s/${proj.shareToken}`);
  await page.waitForSelector("form.sidebar-footer");
  check("no approved banner on v2", (await page.locator(".approved-banner").count()) === 0);
  check("old-version notice points at v1", (await page.locator(".old-version-notice", { hasText: "v1 still has 1 unresolved" }).count()) === 1);
  await page.locator(".sidebar-footer input").fill("Maya");
  await page.locator(".sidebar-footer textarea").fill("v2 looks right");
  await page.locator(".sidebar-footer button", { hasText: "Post" }).click();
  await page.waitForSelector('.comment-card:has-text("v2 looks right")', { timeout: 5000 });
  check("client commented on v2 after the cycle", true);

  // --- client approves v2: deliverable complete ------------------------------
  await page.locator("button", { hasText: "Approve this version" }).click();
  await page.waitForSelector(".approve-box");
  await page.locator(".approve-box button", { hasText: "Confirm" }).click();
  await page.waitForSelector(".approved-banner", { timeout: 5000 });
  const stage = await page.locator(".stage-title").textContent();
  check("stage bar counts the approved v2", stage.includes("1 of 2"), stage);
} finally {
  await browser.close();
  await apiCall("DELETE", `/api/projects/${proj.id}`, { cookie: cookieHdr });
}
finish();
