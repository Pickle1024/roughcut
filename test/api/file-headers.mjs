// Upload guards and the sandbox/CSP headers of served version files.
// Runs inside the app container via scripts/test.sh.
import { check, finish, login, apiOf, setupProject, readFileAsset, BASE } from "../lib/api.mjs";

const cookieHdr = await login();
const api = apiOf(cookieHdr);
const md = await readFileAsset("1-outline-v1.md");

const { proj, del, uploadVersion } = await setupProject(cookieHdr, "File headers " + Date.now());
const uploadRaw = async (deliverableId, bytes, fileName, type) => {
  const f = new FormData();
  f.append("file", new Blob([bytes], { type }), fileName);
  const res = await fetch(`${BASE}/api/projects/${proj.id}/deliverables/${deliverableId}/versions`, {
    method: "POST",
    headers: { cookie: cookieHdr },
    body: f,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};

// rejected uploads: wrong extension, oversize, external links
let r = await uploadRaw(del.text.id, md, "outline.txt", "text/plain");
check("wrong extension rejected", r.status === 400 && r.json?.status === "bad_extension", JSON.stringify(r.json));
r = await uploadRaw(del.text.id, Buffer.alloc(3 * 1024 * 1024), "big.md", "text/markdown");
check("oversize text rejected 413", r.status === 413 && r.json?.status === "too_large", JSON.stringify(r.json));
const withLinks = `<!DOCTYPE html><html><body>
<p>read our <a href="https://example.com/pricing">pricing</a></p>
<img src="https://example.com/logo.png">
</body></html>`;
r = await uploadRaw(del.html.id, withLinks, "board.html", "text/html");
check("html with external links rejected 422", r.status === 422 && r.json?.status === "external_links", JSON.stringify(r.json));

// the served file carries the sandbox CSP
const html = await readFileAsset("2-storyboard-v1.html");
const board = await uploadVersion(del.html.id, html, "2-storyboard-v1.html", "text/html");
const head = await fetch(`${BASE}/api/versions/${board.id}/file`, { headers: { cookie: cookieHdr } });
const csp = head.headers.get("content-security-policy") ?? "";
check("file response sets sandbox CSP", csp.includes("sandbox allow-scripts"), csp);
check("file CSP blocks all sources by default", csp.includes("default-src 'none'"), csp);
check("file response no-store", (head.headers.get("cache-control") ?? "").includes("no-store"));
check("file response nosniff", head.headers.get("x-content-type-options") === "nosniff");
check("file response noindex", head.headers.get("x-robots-tag") === "noindex");

// the client file route serves the same headers; the wrong share token cannot
const clientUrl = `${BASE}/api/share/${proj.shareToken}/versions/${board.id}/file`;
const clientHead = await fetch(clientUrl);
check("client file route serves sandbox CSP too", (clientHead.headers.get("content-security-policy") ?? "").includes("sandbox allow-scripts"));
check("client file route serves content", clientHead.status === 200);
const wrongToken = await fetch(clientUrl.replace(proj.shareToken, "wrongtoken"));
check("wrong share token on file route 404", wrongToken.status === 404);
const noCookie = await fetch(`${BASE}/api/versions/${board.id}/file`);
check("editor file route without cookie 401", noCookie.status === 401);

await api("DELETE", `/api/projects/${proj.id}`, {});
finish();
