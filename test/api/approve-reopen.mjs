// Approve/reopen API matrix. Runs inside the app container via scripts/test.sh.
import { check, finish, clientToken, login, apiOf, setupProject, readFileAsset } from "../lib/api.mjs";

const cookieHdr = await login();
const api = apiOf(cookieHdr);
const md = await readFileAsset("1-outline-v1.md");
const mp4 = await readFileAsset("3-film-v1.mp4");

const { proj, del, uploadVersion } = await setupProject(cookieHdr, "Approve-reopen matrix " + Date.now());
const v1 = await uploadVersion(del.text.id, md, "outline.md", "text/markdown");
const vFilm = await uploadVersion(del.video.id, mp4, "film.mp4", "video/mp4");
check("versions uploaded", Boolean(v1?.id && vFilm?.id));

const tok = clientToken();
const post = (versionId, body) => api("POST", `/api/share/${proj.shareToken}/versions/${versionId}/comments`, { token: tok, body });
const approve = (versionId, body, token = tok) => api("POST", `/api/share/${proj.shareToken}/versions/${versionId}/approve`, { token, body });

await post(v1.id, { authorName: "Client", body: "note one" });
await post(v1.id, { authorName: "Client", body: "note two" });
await post(vFilm.id, { authorName: "Client", body: "film note" });

// payload counts and fields before approval
let share = (await api("GET", `/api/share/${proj.shareToken}`)).json;
let textVersions = share.deliverables.find((d) => d.id === del.text.id).versions;
check("share payload: per-version unresolved", textVersions.find((v) => v.id === v1.id).unresolved === 2);
check("share payload: approvedByName null before approval", textVersions.every((v) => v.approvedByName === null && v.approvedAt === null));
const ed = (await api("GET", `/api/projects/${proj.id}`, {})).json.project;
check("editor payload: per-version unresolved + approvedByName", ed.deliverables.find((d) => d.id === del.text.id).versions[0].unresolved === 2 && ed.deliverables.find((d) => d.id === del.video.id).versions[0].unresolved === 1);

// approve guards
let r = await approve(v1.id, { authorName: "Client" }, null);
check("approve without client token 400", r.status === 400 && r.json?.status === "invalid_token");
r = await approve(v1.id, { authorName: "" });
check("approve without name 400", r.status === 400 && r.json?.status === "validation_error");
r = await approve("cmnonexistent000000000000", { authorName: "Client" });
check("approve unknown version 404", r.status === 404);
r = await api("POST", `/api/share/${proj.shareToken}/versions/${v1.id}/approve`, { body: { authorName: "Client" } });
check("approve without any token 400", r.status === 400);

// approve works and is idempotent
r = await approve(v1.id, { authorName: "Zoe Client" });
check("approve 200 with name and time", r.status === 200 && r.json?.approvedByName === "Zoe Client" && typeof r.json?.approvedAt === "string", JSON.stringify(r.json));
const firstApprovedAt = r.json?.approvedAt;
r = await approve(v1.id, { authorName: "Zoe Client" });
check("approve idempotent, same timestamp", r.status === 200 && r.json?.approvedAt === firstApprovedAt);

// approved version locks writes
r = await post(v1.id, { authorName: "C", body: "late" });
check("comment on approved 409", r.status === 409 && r.json?.status === "version_locked");
r = await post(v1.id, { authorName: "C", body: "late", anchor: null });
check("general comment on approved 409", r.status === 409);
r = await api("DELETE", `/api/share/${proj.shareToken}/comments/${(await api("GET", `/api/share/${proj.shareToken}/versions/${v1.id}/comments`, { token: tok })).json.comments[0].id}`, { token: tok });
check("delete own comment on approved 409", r.status === 409);

// editor can still resolve comments on an approved version
const v1Comments = (await api("GET", `/api/share/${proj.shareToken}/versions/${v1.id}/comments`, { token: tok })).json.comments;
r = await api("PATCH", `/api/comments/${v1Comments[0].id}`, { body: { resolved: true } });
check("editor resolve on approved version 200", r.status === 200);
r = await api("PATCH", `/api/comments/${v1Comments[0].id}`, { body: { resolved: false } });
check("editor reopen comment 200", r.status === 200);

// reopen guards
r = await api("POST", `/api/projects/${proj.id}/versions/${v1.id}/reopen`, { cookie: null });
check("reopen without editor cookie 401", r.status === 401);
r = await api("POST", `/api/projects/${proj.id}/versions/${vFilm.id}/reopen`, { cookie: cookieHdr });
check("reopen non-approved 409 not_approved", r.status === 409 && r.json?.status === "not_approved");
r = await api("POST", `/api/projects/${proj.id}/versions/${v1.id}/reopen`, { cookie: cookieHdr, body: {} });
check("reopen approved latest 200 clears state", r.status === 200 && r.json?.approvedAt === null && r.json?.approvedByName === null, JSON.stringify(r.json));
r = await post(v1.id, { authorName: "C", body: "commenting again" });
check("comment after reopen 201", r.status === 201);
share = (await api("GET", `/api/share/${proj.shareToken}`)).json;
textVersions = share.deliverables.find((d) => d.id === del.text.id).versions;
check("share payload after reopen", textVersions.find((v) => v.id === v1.id).approvedAt === null && textVersions.find((v) => v.id === v1.id).approvedByName === null);

// approved v1 + new upload: approve/reopen stay on the latest only
await approve(v1.id, { authorName: "Zoe Client" });
const v2 = await uploadVersion(del.text.id, md, "outline.md", "text/markdown");
r = await approve(v1.id, { authorName: "Zoe Client" });
check("approve archived v1 409 not_latest", r.status === 409 && r.json?.status === "not_latest");
r = await api("POST", `/api/projects/${proj.id}/versions/${v1.id}/reopen`, { cookie: cookieHdr });
check("reopen archived v1 409 not_latest", r.status === 409 && r.json?.status === "not_latest");
r = await approve(v2.id, { authorName: "Zoe Client" });
check("approve v2 200", r.status === 200 && r.json?.approvedByName === "Zoe Client");
r = await post(v2.id, { authorName: "C", body: "on v2" });
check("comment on approved v2 409", r.status === 409);

// counts: v1 keeps its own unresolved, v2 has none of its own
share = (await api("GET", `/api/share/${proj.shareToken}`)).json;
const tv = share.deliverables.find((d) => d.id === del.text.id).versions;
check("per-version unresolved: v1 vs v2", tv.find((v) => v.id === v1.id).unresolved === 3 && tv.find((v) => v.id === v2.id).unresolved === 0, JSON.stringify(tv.map((v) => ({ n: v.number, u: v.unresolved }))));

// reopen v2
r = await api("POST", `/api/projects/${proj.id}/versions/${v2.id}/reopen`, { cookie: cookieHdr });
check("reopen v2 200", r.status === 200);

await api("DELETE", `/api/projects/${proj.id}`, {});
finish();
