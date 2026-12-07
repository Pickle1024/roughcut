import { createHash } from "node:crypto";

const COOKIE_NAME = "roughcut_session";
const MAX_AGE = 60 * 60 * 24 * 7;

function sessionValue(): string {
  const password = process.env.EDITOR_PASSWORD ?? "";
  return createHash("sha256").update(`roughcut-session-v1:${password}`).digest("hex");
}

export function sessionCookieHeader(): string {
  return `${COOKIE_NAME}=${sessionValue()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}`;
}

export function clearedCookieHeader(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function verifyEditor(request: Request): boolean {
  const expected = sessionValue();
  const cookie = request.headers.get("cookie") ?? "";
  const match = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([a-f0-9]{64})(?:;|$)`).exec(cookie);
  return match !== null && match[1] === expected;
}
