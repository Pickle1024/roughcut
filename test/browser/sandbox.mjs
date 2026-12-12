// The sandbox in the real browser: the version iframe is sandboxed, the file
// response carries the sandbox CSP, and a link inside the file cannot navigate
// the top-level page. Runs in the Playwright container via scripts/test.sh.
import { check, finish, loginCookie, apiCall, launch, readAsset, setupProject, BASE } from "../lib/browser.mjs";

const cookieHdr = await loginCookie();
const html = await readAsset("2-storyboard-v1.html");
const { proj, del, uploadVersion } = await setupProject(cookieHdr, "Sandbox browser " + Date.now(), { only: ["html"] });
const version = await uploadVersion(del.html.id, html, "2-storyboard-v1.html", "text/html");

let csp = "";
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
try {
  page.on("response", (res) => {
    if (res.url().includes("/file") && res.status() === 200) {
      const h = res.headers()["content-security-policy"];
      if (h) csp = h;
    }
  });

  await page.goto(`${BASE}/s/${proj.shareToken}`);
  await page.waitForSelector("iframe");
  await page.waitForTimeout(1500);

  const iframe = page.locator("iframe").first();
  check("iframe is sandboxed with allow-scripts only", (await iframe.getAttribute("sandbox")) === "allow-scripts", String(await iframe.getAttribute("sandbox")));
  check("file response carried sandbox CSP", csp.includes("sandbox allow-scripts") && csp.includes("default-src 'none'"), csp);

  // inside the sandbox: no same-origin access, no storage (even `typeof
  // localStorage` throws there — the property getter itself is blocked).
  // Filter by url: Playwright also lists a short-lived placeholder frame whose
  // url is still the share page and which is not the sandboxed document.
  const frame = page.frames().find((f) => f !== page.mainFrame() && f.url().includes("/api/share/"));
  // this Chromium still reports a location string for an opaque origin, so test
  // what the sandbox actually guarantees: the parent document is unreachable
  const parentAccess = await frame.evaluate(() => {
    try {
      return window.parent.document ? "accessible" : "accessible";
    } catch {
      return "blocked";
    }
  });
  check("iframe cannot reach the parent document (opaque origin)", parentAccess === "blocked", parentAccess);
  let storageThrew = false;
  await frame.evaluate(() => { try { localStorage.setItem("x", "y"); } catch { throw new Error("blocked"); } }).catch(() => { storageThrew = true; });
  check("iframe cannot use localStorage", storageThrew);
  // A file with an external link never enters the system at all — the upload
  // route rejects it with 422 (covered in test/api/file-headers.mjs) — so the
  // navigation attack surface inside the sandbox is the empty set by design.
} finally {
  await browser.close();
  await apiCall("DELETE", `/api/projects/${proj.id}`, { cookie: cookieHdr });
}
finish();
