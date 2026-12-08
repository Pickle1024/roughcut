import { createHash, timingSafeEqual } from "node:crypto";
import { apiLog } from "@/lib/log";
import { createSession, sessionCookieHeader } from "@/lib/auth";

export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    apiLog("/api/auth/login", "POST", 400, "invalid json");
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const provided = typeof (raw as { password?: unknown })?.password === "string" ? (raw as { password: string }).password : "";
  const expected = process.env.EDITOR_PASSWORD;
  if (!expected) {
    apiLog("/api/auth/login", "POST", 500, "EDITOR_PASSWORD not set");
    return Response.json({ status: "not_configured" }, { status: 500 });
  }
  const given = createHash("sha256").update(provided).digest();
  const want = createHash("sha256").update(expected).digest();
  if (!timingSafeEqual(given, want)) {
    apiLog("/api/auth/login", "POST", 401);
    return Response.json({ status: "wrong_password" }, { status: 401 });
  }
  apiLog("/api/auth/login", "POST", 204);
  const token = await createSession();
  return new Response(null, { status: 204, headers: { "Set-Cookie": sessionCookieHeader(token) } });
}
