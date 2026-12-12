// The complete editor-to-client loop over the API, as one readable scenario:
// editor creates a project, adds deliverables, uploads versions, hands out the
// share link; the client comments on everything and approves; the editor
// reopens, uploads a new version; the client approves the new version.
// Runs inside the app container via scripts/test.sh.
import { check, finish, clientToken, login, apiOf, setupProject, readFileAsset } from "../lib/api.mjs";

const cookieHdr = await login();
const api = apiOf(cookieHdr);
const editorName = "Full-flow editor";

// --- editor: project, deliverables, versions -------------------------------
const { proj, del, uploadVersion } = await setupProject(cookieHdr, "Full flow API " + Date.now());
check("project created", Boolean(proj.id && proj.shareToken));

const mdV1 = await readFileAsset("1-outline-v1.md");
const mdV2 = await readFileAsset("1-outline-v2.md");
const html = await readFileAsset("2-storyboard-v1.html");
const mp4 = await readFileAsset("3-film-v1.mp4");

const outlineV1 = await uploadVersion(del.text.id, mdV1, "1-outline-v1.md", "text/markdown");
const boardV1 = await uploadVersion(del.html.id, html, "2-storyboard-v1.html", "text/html");
const filmV1 = await uploadVersion(del.video.id, mp4, "3-film-v1.mp4", "video/mp4");
check("three first versions uploaded", outlineV1.number === 1 && boardV1.number === 1 && filmV1.number === 1);

// --- client: the share link alone grants access -----------------------------
const shareBase = `/api/share/${proj.shareToken}`;
const clientTok = clientToken();
const clientPost = (versionId, body) => api("POST", `${shareBase}/versions/${versionId}/comments`, { token: clientTok, body });

let r = await api("GET", shareBase, {});
check("share payload readable without any cookie", r.status === 200 && r.json.project.name === proj.name, JSON.stringify(r.json).slice(0, 100));

r = await clientPost(outlineV1.id, {
  authorName: "Maya",
  body: "the price question should be answered in the film",
  anchor: {
    selection: { startPath: "ul:nth-of-type(3) > li:nth-of-type(1)", startOffset: 0, endPath: "ul:nth-of-type(3) > li:nth-of-type(1)", endOffset: 36, text: "Should we show the price in the film" },
    text: "Should we show the price in the film",
  },
});
check("client selection comment on outline 201", r.status === 201 && Boolean(r.json?.anchor?.range));
r = await clientPost(boardV1.id, { authorName: "Maya", body: "second shot is too dark", anchor: { path: "main:nth-of-type(1) > section:nth-of-type(2) > img:nth-of-type(1)", text: "", xPct: 33, yPct: 70, rect: { left: 0, top: 0, width: 408, height: 229.5 } } });
check("client image comment on storyboard 201", r.status === 201 && r.json?.anchor?.xPct === 33);
r = await clientPost(filmV1.id, { authorName: "Maya", body: "the box slides in too fast", anchor: { timeSec: 4, endTimeSec: 6 } });
check("client range comment on film 201", r.status === 201 && r.json?.anchor?.endTimeSec === 6);
r = await clientPost(filmV1.id, { authorName: "Maya", body: "logo smaller please", anchor: { timeSec: 9 }, drawing: { strokes: [ { brush: "rect", color: "#ff3b30", points: [ { x: 42, y: 16 }, { x: 58, y: 36 } ] } ] } });
check("client drawing comment on film 201", r.status === 201 && r.json?.drawing?.strokes?.length === 1);

// --- client approves the outline's latest version ---------------------------
r = await api("POST", `${shareBase}/versions/${outlineV1.id}/approve`, { token: clientTok, body: { authorName: "Maya" } });
check("client approves outline v1", r.status === 200 && r.json?.approvedByName === "Maya");
r = await clientPost(outlineV1.id, { authorName: "Maya", body: "too late" });
check("locked version refuses further comments", r.status === 409 && r.json?.status === "version_locked");

// --- editor reopens and ships a new version ---------------------------------
r = await api("POST", `/api/projects/${proj.id}/versions/${outlineV1.id}/reopen`, { cookie: cookieHdr });
check("editor reopens outline v1", r.status === 200 && r.json?.approvedAt === null);
const outlineV2 = await uploadVersion(del.text.id, mdV2, "1-outline-v2.md", "text/markdown");
check("outline v2 uploaded, v1 archived", outlineV2.number === 2);
r = await clientPost(outlineV1.id, { authorName: "Maya", body: "no longer possible" });
check("archived v1 refuses comments after v2", r.status === 409 && r.json?.status === "version_locked");

// --- client approves the new version; deliverable is done -------------------
r = await api("POST", `${shareBase}/versions/${outlineV2.id}/approve`, { token: clientTok, body: { authorName: "Maya" } });
check("client approves outline v2", r.status === 200);
const payload = (await api("GET", shareBase, {})).json;
const versions = payload.deliverables.find((d) => d.id === del.text.id).versions;
check("v2 approved in payload, v1 keeps unresolved count", versions.find((v) => v.id === outlineV2.id).approvedByName === "Maya" && versions.find((v) => v.id === outlineV1.id).unresolved === 1, JSON.stringify(versions.map((v) => ({ n: v.number, a: v.approvedByName, u: v.unresolved }))));

// the wrong client token cannot approve or read nothing extra
r = await api("GET", `${shareBase}/versions/${filmV1.id}/comments`, { token: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" });
check("wrong token still reads the shared version (link grants access)", r.status === 200);
r = await api("GET", `/api/share/wrongtoken/versions/${filmV1.id}/comments`, { token: clientTok });
check("wrong share token 404", r.status === 404);

await api("DELETE", `/api/projects/${proj.id}`, {});
finish();
