// Drawing editing in the real browser: preloaded strokes, seek behavior while
// editing, drawing/undo/clear, save/cancel semantics, text tabs without a
// toolbar. Runs in the Playwright container via scripts/test.sh.
import { check, finish, fatal, clientToken, loginCookie, apiCall, launch, readAsset, setupProject, BASE } from "../lib/browser.mjs";

const DRAWING_A = {
  strokes: [
    { brush: "rect", color: "#ff3b30", points: [ { x: 10, y: 12 }, { x: 55, y: 40 } ] },
    { brush: "freehand", color: "#0a84ff", points: [ { x: 20, y: 20 }, { x: 21.5, y: 22 }, { x: 23, y: 25 }, { x: 26, y: 26.5 }, { x: 30, y: 27 } ] },
  ],
};

(async () => {
  const cookieHdr = await loginCookie();
  const mp4 = await readAsset("3-film-v1.mp4");
  const { proj, del, uploadVersion } = await setupProject(cookieHdr, "Edit-drawing browser " + Date.now(), { only: ["video"] });
  const version = await uploadVersion(del.video.id, mp4, "film.mp4", "video/mp4");

  const tok = clientToken();
  const DRAWING_2 = { strokes: [ { brush: "arrow", color: "#34c759", points: [ { x: 60, y: 70 }, { x: 30, y: 40 } ] } ] };
  const c1 = (await apiCall("POST", `/api/share/${proj.shareToken}/versions/${version.id}/comments`, { token: tok, body: { authorName: "Client", body: "note one", anchor: { timeSec: 10 }, drawing: DRAWING_A } })).json;
  const c2 = (await apiCall("POST", `/api/share/${proj.shareToken}/versions/${version.id}/comments`, { token: tok, body: { authorName: "Client", body: "note two", anchor: { timeSec: 5, endTimeSec: 8 }, drawing: DRAWING_2 } })).json;

  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(([t]) => {
    localStorage.setItem("roughcut:token", t);
    localStorage.setItem("roughcut:name", "Client");
  }, [tok]);
  const page = await ctx.newPage();
  let dialogs = 0;
  page.on("dialog", (d) => { dialogs++; d.dismiss(); });

  await page.goto(`${BASE}/s/${proj.shareToken}`);
  await page.waitForSelector(".comment-card");
  check("card shows drawing badge", (await page.locator(".comment-card .resolved-badge", { hasText: "drawing" }).count()) === 2);

  const card = page.locator(".comment-card", { hasText: "note one" });
  await card.locator("button", { hasText: "Edit" }).click();
  await page.waitForTimeout(600);
  const time = await page.evaluate(() => document.querySelector("video").currentTime);
  const paused = await page.evaluate(() => document.querySelector("video").paused);
  check("edit jumps to the comment second and pauses", Math.abs(time - 10) < 0.6 && paused, `t=${time} paused=${paused}`);
  check("edit box shows draw toolbar with preloaded strokes", (await card.locator(".draw-count").innerText()) === "2/12", await card.locator(".draw-count").innerText());
  check("draft overlay visible with 2 strokes", (await page.locator(".draw-overlay:not(.armed) > *").count()) === 2);
  check("draft overlay ignores pointer events while not armed", await page.locator(".draw-overlay").evaluate((el) => getComputedStyle(el).pointerEvents === "none"));

  // seek while editing: no confirm dialog, strokes hide away from the anchored second
  await page.evaluate(() => { document.querySelector("video").currentTime = 1; });
  await page.waitForTimeout(500);
  check("no seek confirm dialog while editing", dialogs === 0, `dialogs=${dialogs}`);
  check("draft overlay hidden away from the second", (await page.locator(".draw-overlay").count()) === 0, `overlays=${await page.locator(".draw-overlay").count()}`);
  check("back button shows the anchored second", (await page.locator("button", { hasText: "Back to 0:10" }).count()) === 1);
  await page.locator("button", { hasText: "Back to 0:10" }).click();
  await page.waitForTimeout(500);
  const tBack = await page.evaluate(() => document.querySelector("video").currentTime);
  check("back button returns to the second and pauses", Math.abs(tBack - 10) < 0.6 && (await page.evaluate(() => document.querySelector("video").paused)), `t=${tBack}`);
  check("draft overlay visible again", (await page.locator(".draw-overlay:not(.armed) > *").count()) === 2);

  // playback not blocked while editing with a draft; overlay hides while playing away
  await page.evaluate(() => document.querySelector("video").play());
  await page.waitForTimeout(700);
  const playing = await page.evaluate(() => !document.querySelector("video").paused);
  await page.evaluate(() => document.querySelector("video").pause());
  check("playback not force-paused while editing", playing);
  check("overlay stays hidden while paused away", (await page.locator(".draw-overlay").count()) === 0);
  check("back button available after playing away", (await page.locator("button", { hasText: "Back to 0:10" }).count()) === 1);
  await page.evaluate(() => { document.querySelector("video").currentTime = 10; });
  await page.waitForTimeout(400);
  check("draft overlay back at the second", (await page.locator(".draw-overlay:not(.armed) > *").count()) === 2);

  // draw one more stroke
  await card.locator("button", { hasText: "Draw on frame" }).click();
  check("armed overlay takes pointer events", await page.locator(".draw-overlay.armed").evaluate((el) => getComputedStyle(el).pointerEvents === "auto"));
  const box = await page.locator(".draw-overlay").boundingBox();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(box.x + box.width * (0.7 - i * 0.03), box.y + box.height * (0.7 - i * 0.04));
  await page.mouse.up();
  check("stroke added while editing -> 3/12", (await card.locator(".draw-count").innerText()) === "3/12", await card.locator(".draw-count").innerText());
  await card.locator("button", { hasText: "Stop drawing" }).click();

  await card.locator("button", { hasText: "Undo" }).click();
  check("undo drops last stroke -> 2/12", (await card.locator(".draw-count").innerText()) === "2/12");

  await card.locator("button", { hasText: "Clear" }).click();
  check("clear empties draft -> 0/12", (await card.locator(".draw-count").innerText()) === "0/12");
  check("overlay hidden at 0 strokes", (await page.locator(".draw-overlay").count()) === 0);
  check("undo/clear disabled at 0", await card.locator("button", { hasText: "Undo" }).isDisabled() && await card.locator("button", { hasText: "Clear" }).isDisabled());
  check("no remove drawing button", (await card.locator("button", { hasText: "Remove drawing" }).count()) === 0);

  // redraw two strokes, save -> drawing persisted
  await card.locator("button", { hasText: "Draw on frame" }).click();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 4 });
  await page.mouse.up();
  await card.locator("button", { hasText: "Stop drawing" }).click();
  check("one redrawn stroke -> 1/12", (await card.locator(".draw-count").innerText()) === "1/12");
  await card.locator("button", { hasText: "Save" }).click();
  await page.waitForTimeout(600);
  check("edit box closed after save", (await page.locator(".card-actions textarea").count()) === 0);
  check("badge still there after save", (await page.locator(".comment-card .resolved-badge", { hasText: "drawing" }).count()) === 2);

  // click the card -> jump + saved overlay
  await card.click();
  await page.waitForTimeout(400);
  const t2 = await page.evaluate(() => document.querySelector("video").currentTime);
  check("card click jumps to 10s", Math.abs(t2 - 10) < 0.6, `t=${t2}`);
  check("saved drawing overlays after save", (await page.locator(".draw-overlay:not(.armed) > *").count()) === 1);
  check("saved overlay pointer-events none", await page.locator(".draw-overlay").evaluate((el) => getComputedStyle(el).pointerEvents === "none"));

  // clear the drawing and save: comment stays, text only
  await card.locator("button", { hasText: "Edit" }).click();
  await page.waitForTimeout(500);
  check("re-edit preloads 1 stroke", (await card.locator(".draw-count").innerText()) === "1/12");
  await card.locator("button", { hasText: "Clear" }).click();
  check("clear for removal -> 0/12", (await card.locator(".draw-count").innerText()) === "0/12");
  await card.locator("button", { hasText: "Save" }).click();
  await page.waitForTimeout(600);
  check("badge gone after clearing drawing", (await page.locator(".comment-card .resolved-badge", { hasText: "drawing" }).count()) === 1);
  check("comment still listed with text", (await page.locator(".comment-card", { hasText: "note one" }).count()) === 1);
  const apiState = (await apiCall("GET", `/api/share/${proj.shareToken}/versions/${version.id}/comments`, { token: tok })).json.comments.find((c) => c.id === c1.id);
  check("server: drawing null, time unchanged, body intact", apiState.drawing === null && apiState.anchor.timeSec === 10 && apiState.body !== "");

  // second comment keeps its drawing untouched
  const apiState2 = (await apiCall("GET", `/api/share/${proj.shareToken}/versions/${version.id}/comments`, { token: tok })).json.comments.find((c) => c.id === c2.id);
  check("other comment drawing untouched", JSON.stringify(apiState2.drawing) === JSON.stringify(DRAWING_2));

  // cancel keeps the saved drawing
  const card2 = page.locator(".comment-card", { hasText: "note two" });
  await card2.locator("button", { hasText: "Edit" }).click();
  await page.waitForTimeout(500);
  const t3 = await page.evaluate(() => document.querySelector("video").currentTime);
  check("edit range comment jumps to its start", Math.abs(t3 - 5) < 0.6, `t=${t3}`);
  check("range edit preloads its drawing", (await card2.locator(".draw-count").innerText()) === "1/12");
  await card2.locator("button", { hasText: "Clear" }).click();
  await card2.locator("button", { hasText: "Cancel" }).click();
  await page.waitForTimeout(300);
  const apiState3 = (await apiCall("GET", `/api/share/${proj.shareToken}/versions/${version.id}/comments`, { token: tok })).json.comments.find((c) => c.id === c2.id);
  check("cancel keeps saved drawing server-side", JSON.stringify(apiState3.drawing) === JSON.stringify(DRAWING_2));

  // text deliverable edit has no draw toolbar
  await apiCall("POST", `/api/projects/${proj.id}/deliverables`, { body: { name: "Outline", format: "TEXT" }, cookie: cookieHdr });
  const md = await readAsset("1-outline-v1.md");
  const det = (await apiCall("GET", `/api/projects/${proj.id}`, { cookie: cookieHdr })).json.project;
  const textId = det.deliverables.find((d) => d.format === "TEXT")?.id;
  if (!textId) throw new Error("no TEXT deliverable after create: " + JSON.stringify(det.deliverables));
  const vt = await uploadVersion(textId, md, "outline.md", "text/markdown");
  await apiCall("POST", `/api/share/${proj.shareToken}/versions/${vt.id}/comments`, { token: tok, body: { authorName: "Client", body: "text note", anchor: { path: "h1", text: "Hello", xPct: 50, yPct: 50, rect: { left: 0, top: 0, width: 100, height: 10 } } } });
  await page.reload();
  await page.waitForSelector(".comment-card");
  await page.locator(".tab", { hasText: "Outline" }).click();
  await page.waitForTimeout(400);
  const tcard = page.locator(".comment-card", { hasText: "text note" });
  await tcard.locator("button", { hasText: "Edit" }).click();
  check("no draw toolbar on text comment edit", (await tcard.locator(".draw-toolbar").count()) === 0);
  await tcard.locator("button", { hasText: "Save" }).click();
  await page.waitForTimeout(400);

  // 375px: edit toolbar stays inside the viewport
  await page.setViewportSize({ width: 375, height: 700 });
  await page.locator(".tab", { hasText: "Film" }).click();
  await page.waitForTimeout(400);
  const mcard = page.locator(".comment-card", { hasText: "note two" });
  await mcard.locator("button", { hasText: "Edit" }).click();
  await page.waitForTimeout(400);
  const tb = await mcard.locator(".draw-toolbar").boundingBox();
  check("375px: toolbar within viewport", tb && tb.x >= 0 && tb.x + tb.width <= 375.5, JSON.stringify(tb));

  await browser.close();

  // cleanup
  await apiCall("DELETE", `/api/projects/${proj.id}`, { cookie: cookieHdr });

  finish();
})().catch((e) => { console.error(e); process.exit(1); });
