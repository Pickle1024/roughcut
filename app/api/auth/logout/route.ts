import { apiLog } from "@/lib/log";
import { clearedCookieHeader, destroySession } from "@/lib/auth";

export async function POST(request: Request): Promise<Response> {
  await destroySession(request);
  apiLog("/api/auth/logout", "POST", 204);
  return new Response(null, { status: 204, headers: { "Set-Cookie": clearedCookieHeader() } });
}
