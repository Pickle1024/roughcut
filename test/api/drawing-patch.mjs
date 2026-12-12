// Drawing PATCH matrix. Runs inside the app container via scripts/test.sh.
import { check, finish, clientToken, login, apiOf, setupProject, readFileAsset } from "../lib/api.mjs";
import { setApprovedFlag, disconnect } from "../lib/db.mjs";

const cookie = await login();
const api = apiOf(cookie);
const DRAWING_A = {
  strokes: [
    { brush: "rect", color: "#ff3b30", points: [ { x: 10, y: 12 }, { x: 55, y: 40 } ] },
    { brush: "freehand", color: "#0a84ff", points: [ { x: 20, y: 20 }, { x: 21.5, y: 22 }, { x: 23, y: 25 }, { x: 26, y: 26.5 }, { x: 30, y: 27 } ] },
  ],
};
const DRAWING_B = {
  strokes: [ { brush: "arrow", color: "#34c759", points: [ { x: 5, y: 90 }, { x: 40, y: 60 } ] } ],
};

const { proj, del, uploadVersion } = await setupProject(cookie, "Patch-drawing matrix " + Date.now());
const projectId = proj.id;
const shareToken = proj.shareToken;
check("project created with token", Boolean(projectId && shareToken));

const md = await readFileAsset("1-outline-v1.md");
const mp4 = await readFileAsset("3-film-v1.mp4");
const vText = await uploadVersion(del.text.id, md, "outline.md", "text/markdown");
const vVideo = await uploadVersion(del.video.id, mp4, "film.mp4", "video/mp4");
check("versions uploaded", Boolean(vText.id && vVideo.id && vVideo.durationSec > 0), JSON.stringify(vVideo).slice(0, 120));

const tok = clientToken();
const tokOther = clientToken();

const cDrawn = (await api("POST", `/api/share/${shareToken}/versions/${vVideo.id}/comments`, {
  token: tok,
  body: { authorName: "Client", body: "first note", anchor: { timeSec: 10 }, drawing: DRAWING_A },
})).json;
check("video comment with drawing 201", Boolean(cDrawn.id) && JSON.stringify(cDrawn.drawing) === JSON.stringify(DRAWING_A), JSON.stringify(cDrawn.drawing));

const cPlain = (await api("POST", `/api/share/${shareToken}/versions/${vVideo.id}/comments`, {
  token: tok,
  body: { authorName: "Client", body: "second note", anchor: { timeSec: 5, endTimeSec: 8 } },
})).json;
check("video comment without drawing 201, drawing null", Boolean(cPlain.id) && cPlain.drawing === null);

const cText = (await api("POST", `/api/share/${shareToken}/versions/${vText.id}/comments`, {
  token: tok,
  body: { authorName: "Client", body: "text note", anchor: { path: "h1", text: "Title", xPct: 50, yPct: 50, rect: { left: 0, top: 0, width: 100, height: 20 } } },
})).json;
check("text comment 201", Boolean(cText.id));

// --- PATCH on the drawing-bearing video comment ---

let r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "first note (edited)" } });
check("body-only PATCH 200 keeps drawing", r.status === 200 && JSON.stringify(r.json.drawing) === JSON.stringify(DRAWING_A), `status ${r.status}`);
check("PATCH response has no authorTokenHash", !("authorTokenHash" in (r.json ?? {})));
check("PATCH response keeps time", r.json?.anchor?.timeSec === 10 && r.json?.anchor?.endTimeSec === null);

r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "replaced", drawing: DRAWING_B } });
check("drawing replaced via PATCH", r.status === 200 && JSON.stringify(r.json.drawing) === JSON.stringify(DRAWING_B), JSON.stringify(r.json?.drawing));

r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "replaced", timeSec: 999, endTimeSec: 1000 } });
check("anchor fields in PATCH body ignored, time unchanged", r.status === 200 && r.json?.anchor?.timeSec === 10 && r.json?.anchor?.endTimeSec === null, JSON.stringify(r.json?.anchor));

r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tokOther, body: { body: "hijack" } });
check("PATCH with other token 404", r.status === 404, `status ${r.status}`);

// validation parity with POST
const badCases = [
  ["bad brush", { strokes: [ { brush: "oval", color: "#ff3b30", points: [ { x: 1, y: 1 }, { x: 2, y: 2 } ] } ] }],
  ["bad color", { strokes: [ { brush: "rect", color: "#000000", points: [ { x: 1, y: 1 }, { x: 2, y: 2 } ] } ] }],
  ["rect 1 point", { strokes: [ { brush: "rect", color: "#ff3b30", points: [ { x: 1, y: 1 } ] } ] }],
  ["rect 3 points", { strokes: [ { brush: "rect", color: "#ff3b30", points: [ { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 } ] } ] }],
  ["freehand 1 point", { strokes: [ { brush: "freehand", color: "#ff3b30", points: [ { x: 1, y: 1 } ] } ] }],
  ["x below 0", { strokes: [ { brush: "rect", color: "#ff3b30", points: [ { x: -1, y: 1 }, { x: 2, y: 2 } ] } ] }],
  ["y above 100", { strokes: [ { brush: "rect", color: "#ff3b30", points: [ { x: 1, y: 101 }, { x: 2, y: 2 } ] } ] }],
  ["non-numeric x", { strokes: [ { brush: "rect", color: "#ff3b30", points: [ { x: "a", y: 1 }, { x: 2, y: 2 } ] } ] }],
  ["strokes not array", { strokes: "x" }],
  ["drawing not object", "nope"],
  ["13 strokes", { strokes: Array.from({ length: 13 }, () => ({ brush: "arrow", color: "#ff3b30", points: [ { x: 1, y: 1 }, { x: 2, y: 2 } ] })) }],
  ["501 freehand points", { strokes: [ { brush: "freehand", color: "#ff3b30", points: Array.from({ length: 501 }, (_, i) => ({ x: (i % 100), y: (i * 7) % 100 })) } ] }],
  ["oversized 12x500", { strokes: Array.from({ length: 12 }, () => ({ brush: "freehand", color: "#ff3b30", points: Array.from({ length: 500 }, (_, i) => ({ x: (i % 100), y: (i * 3) % 100 })) })) }],
];
for (const [name, drawing] of badCases) {
  r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "x", drawing } });
  check(`PATCH invalid drawing rejected: ${name}`, r.status === 400 && r.json?.status === "invalid_drawing", `status ${r.status} ${JSON.stringify(r.json)}`);
}

// removal
r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "text only now", drawing: null } });
check("PATCH drawing null removes drawing, comment stays", r.status === 200 && r.json?.drawing === null && r.json?.body === "text only now" && r.json?.anchor?.timeSec === 10, JSON.stringify(r.json).slice(0, 200));

r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "drawing back", drawing: DRAWING_A } });
check("drawing re-added after removal", r.status === 200 && JSON.stringify(r.json.drawing) === JSON.stringify(DRAWING_A));

r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "empty strokes", drawing: { strokes: [] } } });
check("PATCH empty strokes stored as null", r.status === 200 && r.json?.drawing === null);

r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "again", drawing: DRAWING_A } });
check("drawing restored again", r.status === 200 && JSON.stringify(r.json.drawing) === JSON.stringify(DRAWING_A));

r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: {} });
check("PATCH without body 400", r.status === 400, `status ${r.status}`);

// comment without drawing: body-only edit keeps null, drawing null is a no-op
r = await api("PATCH", `/api/share/${shareToken}/comments/${cPlain.id}`, { token: tok, body: { body: "plain edited" } });
check("body-only PATCH on no-drawing comment stays null", r.status === 200 && r.json?.drawing === null);
r = await api("PATCH", `/api/share/${shareToken}/comments/${cPlain.id}`, { token: tok, body: { body: "plain edited", drawing: null } });
check("PATCH drawing null on no-drawing comment is a no-op 200", r.status === 200 && r.json?.drawing === null);
r = await api("PATCH", `/api/share/${shareToken}/comments/${cPlain.id}`, { token: tok, body: { body: "range intact", drawing: DRAWING_B } });
check("range comment accepts drawing", r.status === 200 && r.json?.anchor?.timeSec === 5 && r.json?.anchor?.endTimeSec === 8 && JSON.stringify(r.json.drawing) === JSON.stringify(DRAWING_B));
r = await api("PATCH", `/api/share/${shareToken}/comments/${cPlain.id}`, { token: tok, body: { body: "plain again", drawing: null } });
check("range comment drawing removed again", r.status === 200 && r.json?.drawing === null);

// TEXT deliverable: drawing not supported
r = await api("PATCH", `/api/share/${shareToken}/comments/${cText.id}`, { token: tok, body: { body: "text edited", drawing: DRAWING_A } });
check("PATCH drawing on TEXT comment 400 drawing_not_supported", r.status === 400 && r.json?.status === "drawing_not_supported", `status ${r.status} ${JSON.stringify(r.json)}`);
r = await api("PATCH", `/api/share/${shareToken}/comments/${cText.id}`, { token: tok, body: { body: "text edited", drawing: null } });
check("PATCH drawing null on TEXT comment is a no-op 200", r.status === 200 && r.json?.drawing === null && r.json?.body === "text edited", `status ${r.status}`);

// comment lists carry drawing, no hash leak
const list = (await api("GET", `/api/share/${shareToken}/versions/${vVideo.id}/comments`, { token: tok })).json;
const drawnInList = list.comments.find((c) => c.id === cDrawn.id);
check("share comment list carries drawing", JSON.stringify(drawnInList?.drawing) === JSON.stringify(DRAWING_A));
check("share comment list leaks no hash", !JSON.stringify(list).includes("authorTokenHash") && !JSON.stringify(list).includes(tok));
const edList = (await api("GET", `/api/projects/${projectId}/comments`, {})).json;
const drawnInEditor = edList.comments.find((c) => c.id === cDrawn.id);
check("editor comment list carries drawing", JSON.stringify(drawnInEditor?.drawing) === JSON.stringify(DRAWING_A));
check("editor comment list leaks no hash", !JSON.stringify(edList).includes("authorTokenHash"));

// resolved comment cannot be edited
r = await api("PATCH", `/api/comments/${cDrawn.id}`, { body: { resolved: true } });
check("editor resolves 200", r.status === 200);
r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "nope", drawing: DRAWING_B } });
check("PATCH resolved comment 409 comment_resolved", r.status === 409 && r.json?.status === "comment_resolved", `status ${r.status}`);
r = await api("PATCH", `/api/comments/${cDrawn.id}`, { body: { resolved: false } });
check("editor reopens 200", r.status === 200);
r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "editable again", drawing: DRAWING_B } });
check("PATCH after reopen 200", r.status === 200 && JSON.stringify(r.json.drawing) === JSON.stringify(DRAWING_B));

// superseded version: upload v2, old comment locked
const v2 = await uploadVersion(del.video.id, mp4, "film.mp4", "video/mp4");
check("v2 uploaded", Boolean(v2.id && v2.number === 2));
r = await api("PATCH", `/api/share/${shareToken}/comments/${cDrawn.id}`, { token: tok, body: { body: "nope" } });
check("PATCH comment on superseded v1 409 version_locked", r.status === 409 && r.json?.status === "version_locked", `status ${r.status}`);

// approved version lock exercised via the DB flag (the real approve flow has its own suites)
const cV2 = (await api("POST", `/api/share/${shareToken}/versions/${v2.id}/comments`, {
  token: tok,
  body: { authorName: "Client", body: "on v2", anchor: { timeSec: 5 }, drawing: DRAWING_A },
})).json;
check("comment with drawing on v2 201", Boolean(cV2.id) && JSON.stringify(cV2.drawing) === JSON.stringify(DRAWING_A));
await setApprovedFlag(v2.id, true);
r = await api("PATCH", `/api/share/${shareToken}/comments/${cV2.id}`, { token: tok, body: { body: "nope", drawing: null } });
check("PATCH comment on approved version 409", r.status === 409 && r.json?.status === "version_locked", `status ${r.status}`);
await setApprovedFlag(v2.id, false);
r = await api("PATCH", `/api/share/${shareToken}/comments/${cV2.id}`, { token: tok, body: { body: "v2 edited", drawing: null } });
check("PATCH works again after unlock", r.status === 200 && r.json?.drawing === null && r.json?.body === "v2 edited");

// cleanup
r = await api("DELETE", `/api/projects/${projectId}`, {});
check("project deleted 204", r.status === 204);

await disconnect();
finish();
