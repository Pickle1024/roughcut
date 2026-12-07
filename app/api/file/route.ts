import { readFile } from "node:fs/promises";
import path from "node:path";
import { OVERLAY_SCRIPT } from "@/lib/overlay";

const MATERIALS_DIR = path.join(process.cwd(), "materials");
const DEFAULT_FILE = "2-storyboard-v1.html";

export async function GET(request: Request): Promise<Response> {
  const requested = new URL(request.url).searchParams.get("file") ?? DEFAULT_FILE;
  if (!/^[A-Za-z0-9._-]+\.html$/.test(requested)) {
    return new Response("bad file name", { status: 400 });
  }
  let html: string;
  try {
    html = await readFile(path.join(MATERIALS_DIR, requested), "utf8");
  } catch {
    return new Response("material not found", { status: 404 });
  }
  const injected = html.includes("</body>")
    ? html.replace("</body>", `${OVERLAY_SCRIPT}\n</body>`)
    : html + OVERLAY_SCRIPT;
  return new Response(injected, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "sandbox allow-scripts",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
