// Comment-capture behaviors in the real browser: general comments on all
// formats, image pins, timeline pins and ranges, archived and approved
// versions, the editor view, and the small viewport. Runs in the Playwright
// container via scripts/test.sh.
import { check, finish, clientToken, loginCookie, apiCall, launch, readAsset, setupProject, BASE, EDITOR_PASSWORD } from "../lib/browser.mjs";
import { setApprovedFlag, close as closeDb } from "../lib/pg.mjs";

(async () => {
  const cookieHdr = await loginCookie();
  const md = await readAsset("1-outline-v1.md");
  const html = await readAsset("2-storyboard-v1.html");
  const mp4 = await readAsset("3-film-v1.mp4");

  const { proj, del, uploadVersion } = await setupProject(cookieHdr, "General-comments browser " + Date.now());
  await uploadVersion(del.text.id, md, "outline.md", "text/markdown");
  const vHtml = await uploadVersion(del.html.id, html, "board.html", "text/html");
  const vVideo = await uploadVersion(del.video.id, mp4, "film.mp4", "video/mp4");

  const tok = clientToken();
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(([t]) => {
    localStorage.setItem("roughcut:token", t);
    localStorage.setItem("roughcut:name", "Client");
  }, [tok]);
  const page = await ctx.newPage();

  await page.goto(`${BASE}/s/${proj.shareToken}`);
  await page.waitForSelector(".sidebar-footer");

  check("no comment mode toggle", (await page.locator(".switch").count()) === 0 && !(await page.locator(".panel-bar").innerText()).includes("Comment mode"));
  check("hint shows text-variant first", (await page.locator(".sidebar-hint").innerText()).includes("Select text"), await page.locator(".sidebar-hint").innerText());

  // general comment on the text deliverable
  await page.locator(".sidebar-footer textarea").fill("the outline reads well overall");
  await page.locator(".sidebar-footer button", { hasText: "Post" }).click();
  await page.waitForTimeout(500);
  const gCard = page.locator(".comment-card", { hasText: "the outline reads well overall" });
  check("general comment card with General badge", (await gCard.count()) === 1 && /^general$/i.test(await gCard.locator(".general-badge").innerText()));
  check("general box cleared after post", (await page.locator(".sidebar-footer textarea").inputValue()) === "");

  // storyboard: hover picture shows Comment button inside the iframe
  await page.locator(".tab", { hasText: "Storyboard" }).click();
  await page.waitForTimeout(800);
  check("hint on HTML tab is select-text variant", (await page.locator(".sidebar-hint").innerText()).includes("Select text"));
  const frame = page.frameLocator("iframe");
  const img = frame.locator("img").first();
  await img.hover();
  await page.waitForTimeout(200);
  const btn = frame.locator(".roughcut-comment-btn").first();
  check("hover picture shows Comment button", (await btn.count()) === 1 && await btn.isVisible());
  await btn.click();
  await page.waitForTimeout(300);
  check("button opens anchored comment box", (await page.locator(".comment-box .on").innerText()).includes("Comment on:"));
  await page.locator(".comment-box textarea").fill("this image is too dark");
  await page.locator(".comment-box button", { hasText: "Post" }).click();
  await page.waitForTimeout(500);
  check("image comment pin appears", (await page.locator(".pin").count()) === 1);

  // clicking text does nothing
  await frame.locator("p").first().click();
  await page.waitForTimeout(300);
  check("clicking text opens no comment box", (await page.locator(".comment-box").count()) === 0);

  // film: general comment does not move the video
  await page.locator(".tab", { hasText: "Film" }).click();
  await page.waitForTimeout(600);
  check("hint switches to video variant", (await page.locator(".sidebar-hint").innerText()).includes("Pause the video"));
  await page.locator(".sidebar-footer textarea").fill("the opening cube clips through the floor");
  await page.locator(".sidebar-footer button", { hasText: "Post" }).click();
  await page.waitForTimeout(500);
  await page.evaluate(() => { const v = document.querySelector("video"); v.currentTime = 5; v.pause(); });
  await page.waitForTimeout(300);
  await page.locator(".comment-card", { hasText: "the opening cube clips through the floor" }).click();
  await page.waitForTimeout(400);
  const tAfter = await page.evaluate(() => document.querySelector("video").currentTime);
  check("clicking a general card does not seek", Math.abs(tAfter - 5) < 0.2, `t=${tAfter}`);

  // pause -> Comment at button (no mode needed)
  check("Comment at button visible while paused", await page.locator("button", { hasText: "Comment at 0:05" }).isVisible());
  await page.locator("button", { hasText: "Comment at 0:05" }).click();
  await page.waitForTimeout(300);
  await page.locator(".comment-box textarea").fill("slow here");
  await page.locator(".comment-box button", { hasText: "Post" }).click();
  await page.waitForTimeout(500);
  check("single-point pin appears", (await page.locator(".tl-pin:not(.range)").count()) === 1);

  // drag on the timeline creates a range comment
  const tl = await page.locator(".timeline").boundingBox();
  await page.mouse.move(tl.x + tl.width * 0.4, tl.y + tl.height / 2);
  await page.mouse.down();
  await page.mouse.move(tl.x + tl.width * 0.5, tl.y + tl.height / 2);
  check("drag preview band visible", (await page.locator(".tl-drag").count()) === 1);
  await page.mouse.move(tl.x + tl.width * 0.6, tl.y + tl.height / 2);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const head = await page.locator(".comment-box .on").innerText();
  const dur = await page.evaluate(() => document.querySelector("video").duration);
  const fmt = (t) => `0:${String(Math.round(t)).padStart(2, "0")}`;
  const exp = `${fmt(dur * 0.4)} – ${fmt(dur * 0.6)}`;
  check("drag opens box with range", head.includes(`Comment at ${exp}`), JSON.stringify({ head, exp }));
  await page.locator(".comment-box textarea").fill("this whole section drags");
  await page.locator(".comment-box button", { hasText: "Post" }).click();
  await page.waitForTimeout(500);
  check("range pin appears", (await page.locator(".tl-pin.range").count()) === 1, `count=${await page.locator(".tl-pin.range").count()}`);

  // tiny drag is ignored
  await page.mouse.move(tl.x + tl.width * 0.7, tl.y + tl.height / 2);
  await page.mouse.down();
  await page.mouse.move(tl.x + tl.width * 0.705, tl.y + tl.height / 2);
  await page.mouse.up();
  await page.waitForTimeout(300);
  check("tiny drag opens no box", (await page.locator(".comment-box").count()) === 0);

  // drag does not move the playhead
  const tDrag = await page.evaluate(() => document.querySelector("video").currentTime);
  check("timeline drag does not move the playhead", Math.abs(tDrag - 5) < 0.3, `t=${tDrag}`);

  // dismiss hint persists
  await page.locator(".sidebar-hint-dismiss").click();
  await page.waitForTimeout(200);
  check("hint dismissed", (await page.locator(".sidebar-hint").count()) === 0);
  await page.reload();
  await page.waitForSelector(".sidebar-footer");
  check("hint stays dismissed after reload", (await page.locator(".sidebar-hint").count()) === 0);

  // archived version: capture off, footer closed note
  const v2 = await uploadVersion(del.video.id, mp4, "film.mp4", "video/mp4");
  await page.reload();
  await page.waitForSelector(".sidebar-footer");
  await page.locator(".tab", { hasText: "Film" }).click();
  await page.waitForTimeout(400);
  await page.selectOption(".version-select", vVideo.id);
  await page.waitForTimeout(600);
  check("old version footer note", (await page.locator(".sidebar-footer").innerText()).includes("Comments are closed on this version."));
  await page.evaluate(() => { const v = document.querySelector("video"); v.currentTime = 5; v.pause(); });
  await page.waitForTimeout(300);
  check("no Comment at button on old version", (await page.locator("button", { hasText: "Comment at" }).count()) === 0);
  const tlOld = await page.locator(".timeline").boundingBox();
  await page.mouse.move(tlOld.x + tlOld.width * 0.3, tlOld.y + tlOld.height / 2);
  await page.mouse.down();
  await page.mouse.move(tlOld.x + tlOld.width * 0.6, tlOld.y + tlOld.height / 2);
  await page.mouse.up();
  await page.waitForTimeout(300);
  check("no drag box on old version", (await page.locator(".comment-box").count()) === 0);
  await page.selectOption(".version-select", v2.id);
  await page.waitForTimeout(400);

  // approved version (real approve API; the UI flow has its own suite)
  await apiCall("POST", `/api/share/${proj.shareToken}/versions/${v2.id}/approve`, {
    token: tok,
    body: { authorName: "Client" },
  });
  await page.reload();
  await page.waitForSelector(".sidebar-footer");
  await page.locator(".tab", { hasText: "Film" }).click();
  await page.waitForTimeout(500);
  check("approved banner over content", (await page.locator(".approved-banner").innerText()).includes("Comments are closed on this version."), await page.locator(".approved-banner").innerText().catch(() => "ABSENT"));
  check("approved footer note", (await page.locator(".sidebar-footer").innerText()).includes("Comments are closed on this version."));
  await page.evaluate(() => { const v = document.querySelector("video"); v.currentTime = 5; v.pause(); });
  await page.waitForTimeout(300);
  check("no Comment at button on approved version", (await page.locator("button", { hasText: "Comment at" }).count()) === 0);

  // editor side: capture off, general comments visible, resolve works
  const editorPage = await ctx.newPage();
  await editorPage.goto(`${BASE}/`);
  await editorPage.locator('input[type="password"]').fill(EDITOR_PASSWORD);
  await editorPage.locator(".login-card button", { hasText: "Sign in" }).click();
  await editorPage.waitForSelector(".project-card");
  await editorPage.goto(`${BASE}/projects/${proj.id}`);
  await editorPage.waitForSelector(".comment-card");
  const edHint = editorPage.locator(".sidebar-hint");
  check("no hint on editor sidebar", (await edHint.count()) === 0);
  check("no footer form on editor sidebar", (await editorPage.locator(".sidebar-footer form").count()) === 0);
  await editorPage.locator(".tab", { hasText: "Storyboard" }).click();
  await editorPage.waitForTimeout(800);
  const edFrame = editorPage.frameLocator("iframe");
  await edFrame.locator("img").first().hover();
  await editorPage.waitForTimeout(200);
  check("no Comment button in editor preview", (await edFrame.locator(".roughcut-comment-btn:visible").first().count()) === 0);
  await editorPage.locator(".tab", { hasText: "Outline" }).click();
  await editorPage.waitForTimeout(400);
  const edGeneral = editorPage.locator(".comment-card", { hasText: "the outline reads well overall" });
  check("editor sees general comment with badge", (await edGeneral.locator(".general-badge").count()) === 1);
  await edGeneral.locator("button", { hasText: "Mark resolved" }).click();
  await editorPage.waitForTimeout(500);
  check("editor can resolve a general comment", (await editorPage.locator(".comment-card", { hasText: "the outline reads well overall" }).locator(".resolved-badge", { hasText: "resolved" }).count()) === 1);
  await editorPage.close();

  // reopen through the real editor API so the client can comment again
  await apiCall("POST", `/api/projects/${proj.id}/versions/${v2.id}/reopen`, { cookie: cookieHdr });
  await page.setViewportSize({ width: 375, height: 700 });
  await page.evaluate(() => localStorage.removeItem("roughcut:hint-dismissed"));
  await page.reload();
  await page.waitForSelector(".sidebar-footer");
  await page.locator(".tab", { hasText: "Film" }).click();
  await page.waitForTimeout(500);
  const hintBox = await page.locator(".sidebar-hint").boundingBox();
  const footBox = await page.locator(".sidebar-footer").boundingBox();
  check("375px hint inside viewport", hintBox && hintBox.x >= 0 && hintBox.x + hintBox.width <= 375.5, JSON.stringify(hintBox));
  check("375px footer box inside viewport", footBox && footBox.x >= 0 && footBox.x + footBox.width <= 375.5, JSON.stringify(footBox));
  const tlM = await page.locator(".timeline").boundingBox();
  await page.mouse.move(tlM.x + tlM.width * 0.2, tlM.y + tlM.height / 2);
  await page.mouse.down();
  await page.mouse.move(tlM.x + tlM.width * 0.5, tlM.y + tlM.height / 2);
  await page.mouse.up();
  await page.waitForTimeout(300);
  check("375px drag opens range box", (await page.locator(".comment-box .on").innerText()).includes("Comment at"));

  await browser.close();
  await apiCall("DELETE", `/api/projects/${proj.id}`, { cookie: cookieHdr });
  await closeDb();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
