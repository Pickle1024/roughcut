// Direct database access for the API suites. They run inside the app
// container, where the generated Prisma client and DATABASE_URL are available.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export async function setApprovedFlag(versionId, on) {
  await prisma.$executeRawUnsafe(
    on
      ? `UPDATE "Version" SET "approvedAt" = now() WHERE id = '${versionId}'`
      : `UPDATE "Version" SET "approvedAt" = NULL WHERE id = '${versionId}'`,
  );
}

export async function approvedVersionCount() {
  const rows = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Version" WHERE "approvedAt" IS NOT NULL`);
  return rows[0].n;
}

export async function backdateSession(cookieToken) {
  const { createHash } = await import("node:crypto");
  const tokenHash = createHash("sha256").update(cookieToken).digest("hex");
  await prisma.$executeRawUnsafe(
    `UPDATE "Session" SET "expiresAt" = now() - interval '1 hour' WHERE "tokenHash" = '${tokenHash}'`,
  );
}

export async function corruptCommentRange(commentId) {
  await prisma.$executeRawUnsafe(
    `UPDATE "Comment" SET "anchorRange" = jsonb_set("anchorRange", '{endOffset}', '999999') WHERE id = '${commentId}'`,
  );
}

export async function disconnect() {
  await prisma.$disconnect();
}
