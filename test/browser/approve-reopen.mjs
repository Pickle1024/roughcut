// Approve/reopen journey in the real browser: stage bar, inline approve box,
// locked version behavior, editor banner + reopen, upload v2, old-version
// notice. Runs in the Playwright container via scripts/test.sh.
import { check, finish, fatal, loginCookie, apiCall, launch, readAsset, setupProject, BASE, EDITOR_PASSWORD } from "../lib/browser.mjs";
import { approvedVersionCount, close as closeDb } from "../lib/pg.mjs";

(async () => {
  const cookieHdr = await loginCookie();
  const md = await readAsset("1-outline-v1.md");
  const mp4 = await readAsset("3-film-v1.mp4");

  const { proj, del, uploadVersion } = await setupProject(cookieHdr, "Approve-reopen browser " + Date.now(), { only: ["text", "video"] });
  const v1 = await uploadVersion(del.text.id, md, "outline.md", "text/markdown");
  const vFilm = await uploadVersion(del.video.id, mp4, "film.mp4", "video/mp4");
  const share = `/s/${proj.shareToken}`;

  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  try {
    await page.goto(BASE + share);
    await page.waitForSelector(".stage-bar");
    check("client stage bar: 0 of 2 approved", (await page.locator(".stage-title").textContent()).includes("0 of 2"), await page.locator(".stage-title").textContent());
    check("client stage chips have no open counts", !(await page.locator(".stage-chips").textContent()).includes("open"), await page.locator(".stage-chips").textContent());
    check("client chip awaiting", (await page.locator(".stage-chip.awaiting").count()) === 2);

    // one unresolved comment on v1 (via API with its own token) so the confirm mentions it
    const approvedRowsBefore = await approvedVersionCount();
    const clientTok = await page.evaluate(() => localStorage.getItem("roughcut:token"));
    await fetch(`${BASE}/api/share/${proj.shareToken}/versions/${v1.id}/comments`, { method: "POST", headers: { "content-type": "application/json", "x-roughcut-token": clientTok }, body: JSON.stringify({ authorName: "Test Client", body: "please shorten the intro" }) });
    await fetch(`${BASE}/api/share/${proj.shareToken}/versions/${vFilm.id}/comments`, { method: "POST", headers: { "content-type": "application/json", "x-roughcut-token": clientTok }, body: JSON.stringify({ authorName: "Test Client", body: "sound is too low at the start" }) });
    await page.reload();
    await page.waitForSelector(".stage-bar");

    // approve button on latest unlocked; the box expands inline with the count
    const approveBtn = page.locator("button", { hasText: "Approve this version" });
    check("approve button visible on latest", (await approveBtn.count()) === 1);
    await approveBtn.click();
    await page.waitForSelector(".approve-box");
    const onText = await page.locator(".approve-box .on").textContent();
    check("approve box mentions unresolved count", onText.includes("still has 1 unresolved comment"), onText);
    await page.locator(".approve-box input").fill("Test Client");
    await page.locator(".approve-box button", { hasText: "Confirm" }).click();
    await page.waitForSelector(".approved-banner", { timeout: 5000 });
    const banner = await page.locator(".approved-banner").textContent();
    check("approved banner shows who and when", banner.includes("Approved by Test Client") && /\d{4}/.test(banner), banner);
    check("banner says comments are closed", banner.includes("Comments are closed on this version."));
    check("approve button gone after approval", (await approveBtn.count()) === 0);
    check("stage bar: 1 of 2 approved", (await page.locator(".stage-title").textContent()).includes("1 of 2"));
    check("outline chip approved", (await page.locator(".stage-chip.approved", { hasText: "Outline" }).count()) === 1);
    const filmChip = await page.locator(".stage-chip.awaiting", { hasText: "Film" }).textContent();
    check("client film chip awaiting, no open count", filmChip.includes("awaiting approval") && !filmChip.includes("open"), filmChip);
    const opt = await page.locator("select.version-select option").first().textContent();
    check("dropdown shows approved", opt.includes("approved"), opt);

    // capture inert on the approved version: no selection button, footer closed
    const frame = page.frames().find((f) => f !== page.mainFrame() && f.url().includes("/file"));
    const h3 = frame.locator("h1, h2, h3, p").first();
    await h3.scrollIntoViewIfNeeded();
    const box = await h3.boundingBox();
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(800);
    check("no selection button on approved version", !(await frame.locator(".roughcut-sel-btn").isVisible()));
    check("footer closed on approved version", (await page.locator(".sidebar-footer").textContent()).includes("Comments are closed"));

    // editor: sign in inside the browser, then banner with who/when + reopen
    await page.goto(BASE + "/");
    await page.locator('.login-card input[type="password"]').fill(EDITOR_PASSWORD);
    await page.locator('.login-card button[type="submit"]').click();
    await page.waitForSelector(".workspace");
    await page.goto(BASE + `/projects/${proj.id}`);
    await page.waitForSelector(".approved-banner");
    check(
      "editor upload button present on every format (TEXT regression)",
      (await page.locator("button", { hasText: "Upload new version of Outline (.md)" }).count()) === 1,
      "missing on the Outline tab"
    );
    const edBanner = await page.locator(".approved-banner").textContent();
    check("editor banner shows who approved", edBanner.includes("Approved by Test Client"), edBanner);
    check("editor stage bar shows open counts", (await page.locator(".stage-chips").textContent()).includes("open"));
    await page.locator(".approved-banner button", { hasText: "Reopen for comments" }).click();
    await page.waitForTimeout(800);
    check("editor banner gone after reopen", (await page.locator(".approved-banner").count()) === 0);

    // client can comment again
    await page.goto(BASE + share);
    await page.waitForSelector("form.sidebar-footer");
    check("client comment box back after reopen", true);
    await page.locator(".sidebar-footer input").fill("Test Client");
    await page.locator(".sidebar-footer textarea").fill("one more thought");
    await page.locator(".sidebar-footer button", { hasText: "Post" }).click();
    // the click does not await the network: wait for the NEW card specifically
    await page.waitForSelector('.comment-card:has-text("one more thought")', { timeout: 5000 });
    check("client commented after reopen", (await page.locator(".comment-card").count()) === 2);

    // re-approve via browser box (prefilled name this time)
    await page.locator("button", { hasText: "Approve this version" }).click();
    await page.waitForSelector(".approve-box");
    const prefilled = await page.locator(".approve-box input").inputValue();
    check("approve name prefilled from stored name", prefilled === "Test Client", prefilled);
    await page.locator(".approve-box button", { hasText: "Confirm" }).click();
    await page.waitForSelector(".approved-banner", { timeout: 5000 });

    // upload v2 (editor API): v1 archived+approved; latest v2 shows the old-version notice
    const v2 = await uploadVersion(del.text.id, md, "outline.md", "text/markdown");
    await page.reload();
    await page.waitForSelector(".stage-bar");
    check("stage flips back to awaiting after v2", (await page.locator(".stage-chip.awaiting", { hasText: "Outline" }).textContent()).includes("Outline"), await page.locator(".stage-chips").textContent());
    const notice = page.locator(".old-version-notice", { hasText: "v1 still has" });
    check("old-version notice with count on v2", (await notice.count()) === 1 && (await notice.textContent()).includes("2 unresolved"), await notice.first().textContent().catch(() => ""));
    await notice.locator("button", { hasText: "Review" }).click();
    await page.waitForTimeout(500);
    check("review switches to v1", await page.locator("select.version-select").inputValue() === v1.id);
    check("v1 shows both banners (old + approved)", (await page.locator(".approved-banner").count()) === 1 && (await page.locator(".warn-banner").count()) === 1);
    // approving an archived version is impossible: no approve button on v1
    check("no approve button on archived v1", (await page.locator("button", { hasText: "Approve this version" }).count()) === 0);

    // stale flag hygiene: exactly one more approved version than before this run
    const flags = await approvedVersionCount();
    check("db: exactly this run's approval persisted", flags === approvedRowsBefore + 1, String(flags));
    check("uploaded v2 row exists", Boolean(v2.id));
  } catch (e) {
    fatal(e);
  } finally {
    await browser.close();
    await apiCall("DELETE", `/api/projects/${proj.id}`, { cookie: cookieHdr });
    await closeDb();
  }
  finish();
})();
