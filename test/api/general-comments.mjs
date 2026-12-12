// API validation and behavior matrix for comments on all three formats.
// Runs inside the app container via scripts/test.sh.
import { check, finish, clientToken, login, apiOf, setupProject, readFileAsset, BASE } from "../lib/api.mjs";
import { backdateSession, disconnect } from "../lib/db.mjs";

const cookieHdr = await login();
const api = apiOf(cookieHdr);
const md = await readFileAsset("1-outline-v1.md");
const mp4 = await readFileAsset("3-film-v1.mp4");
const html = await readFileAsset("2-storyboard-v1.html");
const DRAWING_A = { strokes: [ { brush: "rect", color: "#ff3b30", points: [ { x: 10, y: 12 }, { x: 55, y: 40 } ] } ] };

const { proj, del, uploadVersion } = await setupProject(cookieHdr, "General-comments matrix " + Date.now());
const vText = await uploadVersion(del.text.id, md, "outline.md", "text/markdown");
const vHtml = await uploadVersion(del.html.id, html, "board.html", "text/html");
const vVideo = await uploadVersion(del.video.id, mp4, "film.mp4", "video/mp4");
check("versions uploaded", Boolean(vText?.id && vHtml?.id && vVideo?.id));

const tok = clientToken();
const tokOther = clientToken();
const post = (versionId, body) => api("POST", `/api/share/${proj.shareToken}/versions/${versionId}/comments`, { token: tok, body });

// general comments on all three formats
let r = await post(vText.id, { authorName: "Client", body: "the outline reads well overall" });
check("general TEXT comment 201", r.status === 201, JSON.stringify(r.json).slice(0, 150));
check("general TEXT has no anchor fields", r.json?.anchor?.path === "" && r.json?.anchor?.text === "" && r.json?.anchor?.timeSec === null && r.json?.anchor?.endTimeSec === null, JSON.stringify(r.json?.anchor));
const gText = r.json;

r = await post(vHtml.id, { authorName: "Client", body: "the page feels slow overall" });
check("general HTML comment 201", r.status === 201);
const gHtml = r.json;

r = await post(vVideo.id, { authorName: "Client", body: "the opening cube clips through the floor" });
check("general VIDEO comment 201, no time", r.status === 201 && r.json?.anchor?.timeSec === null && r.json?.anchor?.endTimeSec === null, JSON.stringify(r.json));
const gVideo = r.json;

r = await post(vVideo.id, { authorName: "Client", body: "explicit null anchor", anchor: null });
check("explicit anchor null is general too", r.status === 201 && r.json?.anchor?.timeSec === null);

// drawing rules
r = await post(vVideo.id, { authorName: "C", body: "x", drawing: DRAWING_A });
check("drawing on general video comment 400 drawing_needs_anchor", r.status === 400 && r.json?.status === "drawing_needs_anchor", JSON.stringify(r.json));
r = await post(vVideo.id, { authorName: "C", body: "x", anchor: { timeSec: 5 }, drawing: DRAWING_A });
check("drawing with time anchor still 201", r.status === 201 && JSON.stringify(r.json.drawing) === JSON.stringify(DRAWING_A));
r = await post(vText.id, { authorName: "C", body: "x", drawing: DRAWING_A });
check("drawing on general TEXT comment 400", r.status === 400 && r.json?.status === "drawing_not_supported");

// anchored comments still work
r = await post(vText.id, { authorName: "C", body: "x", anchor: { path: "h1", text: "Title", xPct: 50, yPct: 50, rect: { left: 0, top: 0, width: 100, height: 20 } } });
check("element anchor on TEXT still 201", r.status === 201 && r.json?.anchor?.path === "h1");
r = await post(vVideo.id, { authorName: "C", body: "x", anchor: { timeSec: 10, endTimeSec: 12 } });
check("time anchor on VIDEO still 201", r.status === 201 && r.json?.anchor?.timeSec === 10 && r.json?.anchor?.endTimeSec === 12);
r = await post(vVideo.id, { authorName: "C", body: "x", anchor: { timeSec: 9999 } });
check("bad time anchor still 400", r.status === 400 && r.json?.status === "invalid_anchor");
r = await post(vText.id, { authorName: "C", body: "" });
check("empty body general 400", r.status === 400 && r.json?.status === "validation_error");
r = await post(vText.id, { authorName: "", body: "x" });
check("empty name general 400", r.status === 400);

// selection anchors on TEXT/HTML
const SEL = { startPath: "h1", startOffset: 0, endPath: "h1", endOffset: 5, text: "Title" };
r = await post(vText.id, { authorName: "C", body: "on the selected passage", anchor: { selection: SEL, text: "Title" } });
check("selection anchor TEXT 201", r.status === 201 && r.json?.anchor?.range?.startPath === "h1" && r.json?.anchor?.range?.startOffset === 0 && r.json?.anchor?.range?.endOffset === 5 && r.json?.anchor?.text === "Title", JSON.stringify(r.json).slice(0, 200));
const selComment = r.json;
check("selection comment is not general", Boolean(selComment?.anchor?.range));
r = await post(vHtml.id, { authorName: "C", body: "on the html passage", anchor: { selection: { startPath: "p", startOffset: 0, endPath: "p", endOffset: 20, text: "the paragraph" }, text: "the paragraph" } });
check("selection anchor HTML 201", r.status === 201 && r.json?.anchor?.range?.endPath === "p");
r = await post(vText.id, { authorName: "C", body: "x", anchor: { selection: { startPath: "h1", startOffset: -1, endPath: "h1", endOffset: 5, text: "Title" }, text: "Title" } });
check("negative offset 400", r.status === 400 && r.json?.status === "invalid_anchor");
r = await post(vText.id, { authorName: "C", body: "x", anchor: { selection: { startPath: "h1", startOffset: 0, endPath: "h1", endOffset: 5.5, text: "Title" }, text: "Title" } });
check("non-integer offset 400", r.status === 400 && r.json?.status === "invalid_anchor");
r = await post(vText.id, { authorName: "C", body: "x", anchor: { selection: { startPath: "h1", startOffset: 0, endPath: "h1", endOffset: 5, text: "" }, text: "" } });
check("empty quote 400", r.status === 400 && r.json?.status === "invalid_anchor");
r = await post(vText.id, { authorName: "C", body: "x", anchor: { selection: { startPath: "h1", startOffset: 0, endPath: "h1", endOffset: 5 } } });
check("missing quote text 400", r.status === 400 && r.json?.status === "invalid_anchor");
r = await post(vText.id, { authorName: "C", body: "x", anchor: { selection: { startPath: "h1", startOffset: 0, endPath: "h1", endOffset: 5, text: "T" }, text: "T" } });
check("start==end offsets accepted (shape only)", r.status === 201);
r = await post(vText.id, { authorName: "C", body: "x", anchor: { selection: { startPath: "#a > ".repeat(70) + "h1", startOffset: 0, endPath: "h1", endOffset: 5, text: "T" }, text: "T" } });
check("path too deep 400", r.status === 400 && r.json?.status === "invalid_anchor");
r = await post(vVideo.id, { authorName: "C", body: "x", anchor: { selection: SEL, text: "Title" } });
check("selection anchor on VIDEO 400", r.status === 400 && r.json?.status === "invalid_anchor");
r = await post(vText.id, { authorName: "C", body: "x", anchor: { selection: "garbage" } });
check("garbage selection 400", r.status === 400 && r.json?.status === "invalid_anchor");
r = await api("GET", `/api/share/${proj.shareToken}/versions/${vText.id}/comments`, { token: tok });
const selInList = r.json?.comments?.find((c) => c.id === selComment?.id);
check("selection round-trips in list", selInList?.anchor?.range?.startPath === "h1" && selInList?.anchor?.text === "Title", JSON.stringify(selInList?.anchor));
const edSel = (await api("GET", `/api/projects/${proj.id}/comments`, {})).json;
check("editor list carries selection range", edSel.comments.some((c) => c.anchor.range?.startPath === "h1"));
r = await api("PATCH", `/api/share/${proj.shareToken}/comments/${selComment.id}`, { token: tok, body: { body: "edited selection" } });
check("own selection comment edit 200", r.status === 200 && r.json?.anchor?.range?.startPath === "h1");

// lists carry general comments with null anchors, no hash leak
const list = (await api("GET", `/api/share/${proj.shareToken}/versions/${vVideo.id}/comments`, { token: tok })).json;
const gInList = list.comments.find((c) => c.id === gVideo.id);
check("share list carries general comment", Boolean(gInList) && gInList.anchor.timeSec === null && gInList.anchor.path === "");
check("no hash leak", !JSON.stringify(list).includes("authorTokenHash") && !JSON.stringify(list).includes(tok));
const edList = (await api("GET", `/api/projects/${proj.id}/comments`, {})).json;
check("editor list carries general comments", edList.comments.filter((c) => c.anchor.timeSec === null && !c.anchor.path).length >= 2);

// own edit/delete rules apply to general comments
r = await api("PATCH", `/api/share/${proj.shareToken}/comments/${gVideo.id}`, { token: tokOther, body: { body: "hijack" } });
check("other token 404", r.status === 404);
r = await api("PATCH", `/api/share/${proj.shareToken}/comments/${gVideo.id}`, { token: tok, body: { body: "edited general" } });
check("own general edit 200", r.status === 200 && r.json?.body === "edited general" && r.json?.anchor?.timeSec === null);
r = await api("PATCH", `/api/comments/${gVideo.id}`, { body: { resolved: true } });
check("resolve general 200", r.status === 200);
r = await api("PATCH", `/api/share/${proj.shareToken}/comments/${gVideo.id}`, { token: tok, body: { body: "nope" } });
check("resolved general edit 409", r.status === 409);
r = await api("PATCH", `/api/comments/${gVideo.id}`, { body: { resolved: false } });
check("reopen general 200", r.status === 200);

// archived version: general comments refused
const mp4v2 = await uploadVersion(del.video.id, mp4, "film.mp4", "video/mp4");
check("v2 uploaded", Boolean(mp4v2?.id && mp4v2.number === 2));
r = await post(vVideo.id, { authorName: "C", body: "late general" });
check("general on archived version 409", r.status === 409 && r.json?.status === "version_locked");

// delete own general comment
r = await api("DELETE", `/api/share/${proj.shareToken}/comments/${gHtml.id}`, { token: tok });
check("delete own general 204", r.status === 204);

// --- sessions and shareUrl (the test compose sets APP_URL to the share origin) ---
check("shareUrl built from APP_URL", proj.shareUrl === `http://localhost:3001/s/${proj.shareToken}`, JSON.stringify(proj.shareUrl));

const loginAgain = async () =>
  (await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: process.env.EDITOR_PASSWORD }) })).headers.getSetCookie()[0].split(";")[0];
const c1 = await loginAgain();
const c2 = await loginAgain();
check("two logins issue different session cookies", c1.length > 0 && c2.length > 0 && c1 !== c2, `${c1} vs ${c2}`);
check("fresh session authenticates", (await api("GET", "/api/projects", { cookie: c2 })).status === 200);

await fetch(`${"http://localhost:3000"}/api/auth/logout`, { method: "POST", headers: { cookie: c1 } });
check("logged-out session cookie is rejected", (await api("GET", "/api/projects", { cookie: c1 })).status === 401);

await backdateSession(c2.split("=")[1]);
check("expired session cookie is rejected", (await api("GET", "/api/projects", { cookie: c2 })).status === 401);

await api("DELETE", `/api/projects/${proj.id}`, {});
await disconnect();
finish();
