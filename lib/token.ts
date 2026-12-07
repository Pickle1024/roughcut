import { createHash } from "node:crypto";

export function hashClientToken(raw: string): string {
  return createHash("sha256").update(`roughcut-client-token-v1:${raw}`).digest("hex");
}

export function isValidClientTokenShape(raw: unknown): raw is string {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{43}$/.test(raw);
}

export function clientTokenFromRequest(request: Request): string | null {
  const header = request.headers.get("x-roughcut-token");
  if (header === null) return null;
  return isValidClientTokenShape(header.trim()) ? header.trim() : null;
}
