// Shared helpers for the browser suites (they run in the Playwright container).
import { chromium } from "playwright";

export const BASE = process.env.BASE ?? "http://localhost:3001";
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

export function finish() {
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

export function clientToken() {
  const bytes = Buffer.alloc(32);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64url");
}

export async function loginCookie() {
  if (!EDITOR_PASSWORD) throw new Error("EDITOR_PASSWORD not set");
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: EDITOR_PASSWORD }),
  });
  if (res.status !== 204) throw new Error(`login failed: ${res.status}`);
  return res.headers.getSetCookie()[0].split(";")[0];
}

export async function apiCall(method, path, { body, token, cookie, form } = {}) {
  const headers = {};
  if (token) headers["x-roughcut-token"] = token;
  if (cookie) headers.cookie = cookie;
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
  return { status: res.status, json };
}

// Launch chromium; CHANNEL=chrome opts into the locally installed stable Chrome.
export function launch(options = {}) {
  return chromium.launch(
    process.env.CHANNEL ? { ...options, channel: process.env.CHANNEL } : options,
  );
}

export async function readAsset(name) {
  const { readFileSync } = await import("node:fs");
  return readFileSync(`${ASSETS}/${name}`);
}

export async function setupProject(cookieHdr, name, { only } = {}) {
  const proj = (await apiCall("POST", "/api/projects", { body: { name }, cookie: cookieHdr })).json;
  const del = {};
  for (const [key, dName, format] of [
    ["text", "Outline", "TEXT"],
    ["html", "Storyboard", "HTML"],
    ["video", "Film", "VIDEO"],
  ]) {
    if (only && !only.includes(key)) continue;
    del[key] = (
      await apiCall("POST", `/api/projects/${proj.id}/deliverables`, {
        body: { name: dName, format },
        cookie: cookieHdr,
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
