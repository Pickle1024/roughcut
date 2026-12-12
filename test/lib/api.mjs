// Shared helpers for the API suites (they run inside the app container).
export const BASE = process.env.BASE ?? "http://localhost:3000";
export const EDITOR_PASSWORD = process.env.EDITOR_PASSWORD ?? "";
export const ASSETS = process.env.ASSETS ?? "prisma/seed-assets";

let pass = 0;
let fail = 0;

export function check(name, cond, extra = "") {
  if (cond) {
    pass++;
    console.log(`ok   ${name}`);
  } else {
    fail++;
    console.log(`FAIL ${name} ${extra}`);
  }
}

export function fatal(e) {
  fail++;
  console.log(`FATAL ${e?.message ?? e}`);
}

export function counts() {
  return { pass, fail };
}

export function finish() {
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

export function clientToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return Buffer.from(binary, "binary").toString("base64url");
}

export async function login() {
  if (!EDITOR_PASSWORD) throw new Error("EDITOR_PASSWORD not set");
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: EDITOR_PASSWORD }),
  });
  if (res.status !== 204) throw new Error(`login failed: ${res.status}`);
  return res.headers.getSetCookie()[0].split(";")[0];
}

export function api(cookie) {
  return async (method, path, { body, token, cookie: override, form } = {}) => {
    const headers = {};
    if (token) headers["x-roughcut-token"] = token;
    if (override ?? cookie) headers.cookie = override ?? cookie;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(BASE + path, { method, headers, body: payload });
    let json = null;
    try {
      json = await res.json();
    } catch {}
    return { status: res.status, json, headers: res.headers };
  };
}

export async function readFileAsset(name) {
  const { readFile } = await import("node:fs/promises");
  return readFile(`${ASSETS}/${name}`);
}

// Creates a project with the three standard deliverables and an upload helper.
export async function setupProject(cookieHdr, name, { only } = {}) {
  const call = apiOf(cookieHdr);
  const proj = (await call("POST", "/api/projects", { body: { name } })).json;
  const del = {};
  for (const [key, dName, format] of [
    ["text", "Outline", "TEXT"],
    ["html", "Storyboard", "HTML"],
    ["video", "Film", "VIDEO"],
  ]) {
    if (only && !only.includes(key)) continue;
    del[key] = (
      await call("POST", `/api/projects/${proj.id}/deliverables`, {
        body: { name: dName, format },
      })
    ).json.deliverable;
  }
  const uploadVersion = async (deliverableId, bytes, fileName, type) => {
    const f = new FormData();
    f.append("file", new Blob([bytes], { type }), fileName);
    const res = await fetch(
      `${BASE}/api/projects/${proj.id}/deliverables/${deliverableId}/versions`,
      { method: "POST", headers: { cookie: cookieHdr }, body: f },
    );
    const j = await res.json();
    if (!j?.version) throw new Error(`upload failed ${res.status}: ${JSON.stringify(j).slice(0, 200)}`);
    return j.version;
  };
  return { proj, del, uploadVersion };
}

export function apiOf(cookie) {
  return async (method, path, { body, token, cookie: override } = {}) => {
    const headers = {};
    const hasCookie = override !== undefined ? override : cookie;
    if (hasCookie) headers.cookie = hasCookie;
    if (token) headers["x-roughcut-token"] = token;
    let payload;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(BASE + path, { method, headers, body: payload });
    let json = null;
    try {
      json = await res.json();
    } catch {}
    return { status: res.status, json };
  };
}
