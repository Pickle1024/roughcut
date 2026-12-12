// Text-selection capture in the real browser: the floating button, the quote
// in the box header, highlights surviving reload and resize, honest failure on
// a corrupted range. Runs in the Playwright container via scripts/test.sh.
import { check, finish, fatal, loginCookie, apiCall, launch, readAsset, setupProject, BASE } from "../lib/browser.mjs";
import { corruptCommentRange, close as closeDb } from "../lib/pg.mjs";

(async () => {
  const cookieHdr = await loginCookie();
  const html = await readAsset("2-storyboard-v1.html");
  const { proj, del, uploadVersion } = await setupProject(cookieHdr, "Selection browser " + Date.now(), { only: ["html"] });
  const version = await uploadVersion(del.html.id, html, "board.html", "text/html");
  const share = `/s/${proj.shareToken}`;

  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  try {
    await page.goto(BASE + share);
    await page.waitForSelector(".sidebar-footer");
    const frame = await (async () => {
      for (let i = 0; i < 40; i++) {
        const f = page.frames().find((fr) => fr !== page.mainFrame() && fr.url().includes("/file"));
        if (f && (await f.locator("h3").first().isVisible().catch(() => false))) return f;
        await page.waitForTimeout(250);
      }
      throw new Error("deliverable frame with shots not found");
    })();

    // Pick a heading far down the document: shrinking the window rewraps the
    // content above it, so its position must move while the highlight follows.
    const h3 = frame.locator("h3").last();
    await h3.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const box = await h3.boundingBox();
    const h3Text = (await h3.textContent()).replace(/\s+/g, " ").trim();

    // 1. drag-select the heading, the Comment button appears ABOVE the selection
    await page.mouse.move(box.x + 3, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 140, box.y + box.height / 2, { steps: 10 });
    await page.mouse.up();
    const btn = frame.locator(".roughcut-sel-btn").first();
    await btn.waitFor({ state: "visible", timeout: 5000 });
    const btnBox = await btn.boundingBox();
    check("comment button above selection (mobile menu stays clear)", btnBox.y + btnBox.height <= box.y + 2, JSON.stringify({ btnBox, box }));

    // 2. click it: pending highlight shows, box opens with the quote
    await btn.click();
    await page.waitForSelector(".comment-box", { timeout: 5000 });
    const onLabel = await page.locator(".comment-box .on").textContent();
    const quoted = onLabel.replace(/^.*“/, "").replace(/”.*$/, "").trim();
    check("box header carries the quote", onLabel.includes("Comment on:") && quoted.length > 0 && h3Text.toLowerCase().includes(quoted.toLowerCase()), JSON.stringify(onLabel));
    await page.waitForSelector(".sel-hl.pending", { timeout: 5000 });
    check("pending highlight drawn while box is open", true);

    // 3. post the comment
    await page.locator(".comment-box input").fill("Client");
    await page.locator(".comment-box textarea").fill("this heading needs a shorter phrase");
    await page.locator(".comment-box button.primary").click();
    await page.waitForSelector(".comment-card", { timeout: 5000 });
    const cardText = await page.locator(".comment-card").first().textContent();
    check("card shows quote", cardText.includes("“"), cardText.slice(0, 120));
    await page.waitForSelector(".sel-hl:not(.pending)", { timeout: 5000 });
    check("saved highlight drawn", (await page.locator(".sel-hl:not(.pending)").count()) > 0);
    check("selection pin drawn", (await page.locator(".pin").count()) > 0);

    // 4. reload: highlight and pin rebuild from the stored range
    await page.reload();
    await page.waitForSelector(".comment-card", { timeout: 10000 });
    await page.waitForSelector(".sel-hl:not(.pending)", { timeout: 10000 });
    check("highlight survives reload", true);

    // 5. window resize: rects re-measured, highlight still covers the text
    const before = await page.locator(".sel-hl:not(.pending)").first().boundingBox();
    await page.setViewportSize({ width: 900, height: 900 });
    await page.waitForTimeout(1200);
    const after = await page.locator(".sel-hl:not(.pending)").first().boundingBox();
    // the reload in step 4 detached the old frame handle: re-resolve it
    const frame2 = page.frames().find((f) => f !== page.mainFrame() && f.url().includes("/file"));
    const h3After = await frame2.locator("h3").last().boundingBox();
    const overlaps =
      after &&
      after.x <= h3After.x + h3After.width &&
      after.x + after.width >= h3After.x &&
      after.y <= h3After.y + h3After.height &&
      after.y + after.height >= h3After.y;
    check(
      "highlight re-measured after resize (moved with the text)",
      Boolean(overlaps) && Math.abs(after.y - before.y) > 2,
      JSON.stringify({ before, after, h3After })
    );
    check("no false mismatch after resize", (await page.locator(".quote.missing").count()) === 0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(800);

    // 6. edit own selection comment: text changes, anchor stays
    await page.locator(".comment-card button", { hasText: "Edit" }).first().click();
    await page.locator(".card-actions textarea").fill("shorter phrase, please");
    await page.locator(".card-actions button", { hasText: "Save" }).click();
    await page.waitForTimeout(800);
    check(
      "edited body shows, anchor intact",
      (await page.locator(".comment-card").first().textContent()).includes("shorter phrase, please") &&
        (await page.locator(".sel-hl:not(.pending)").count()) > 0
    );

    // 7. corrupt the stored range server-side: no highlight, honest note on the card
    const token = await page.evaluate(() => localStorage.getItem("roughcut:token"));
    const list = await (await fetch(`${BASE}/api/share/${proj.shareToken}/versions/${version.id}/comments`, { headers: { "x-roughcut-token": token } })).json();
    const commentId = list.comments[0].id;
    await corruptCommentRange(commentId);
    await page.reload();
    await page.waitForSelector(".comment-card", { timeout: 10000 });
    await page.waitForTimeout(1200);
    check("corrupt range: no highlight drawn", (await page.locator(".sel-hl").count()) === 0);
    const missing = await page.locator(".quote.missing").textContent().catch(() => null);
    check("corrupt range: card says passage not found", Boolean(missing && missing.includes("find this passage on the page")), JSON.stringify(missing));
  } catch (e) {
    fatal(e);
  } finally {
    await browser.close();
    await apiCall("DELETE", `/api/projects/${proj.id}`, { cookie: cookieHdr });
    await closeDb();
  }
  finish();
})();
