import { apiLog } from "@/lib/log";
import { clearedCookieHeader } from "@/lib/auth";

export async function POST(): Promise<Response> {
  apiLog("/api/auth/logout", "POST", 204);
  return new Response(null, { status: 204, headers: { "Set-Cookie": clearedCookieHeader() } });
}
