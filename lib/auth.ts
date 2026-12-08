import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";

const COOKIE_NAME = "roughcut_session";
const MAX_AGE = 60 * 60 * 24 * 7;

const TOKEN_RE = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([A-Za-z0-9_-]{43})(?:;|$)`);

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function cookieToken(request: Request): string | null {
  const match = TOKEN_RE.exec(request.headers.get("cookie") ?? "");
  return match ? match[1] : null;
}

export function sessionCookieHeader(token: string): string {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}`;
}

export function clearedCookieHeader(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export async function createSession(): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await prisma.session.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  await prisma.session.create({
    data: { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + MAX_AGE * 1000) },
  });
  return token;
}

export async function verifyEditor(request: Request): Promise<boolean> {
  const token = cookieToken(request);
  if (!token) return false;
  const session = await prisma.session.findUnique({ where: { tokenHash: hashToken(token) } });
  return session !== null && session.expiresAt.getTime() > Date.now();
}

export async function destroySession(request: Request): Promise<void> {
  const token = cookieToken(request);
  if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}
