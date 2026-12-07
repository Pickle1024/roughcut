import { prisma } from "@/lib/db";
import { ensureFilesDir } from "@/lib/storage";

export async function GET(): Promise<Response> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const filesDir = await ensureFilesDir();
    return Response.json({ status: "ok", db: "up", filesDir });
  } catch {
    return Response.json({ status: "error" }, { status: 500 });
  }
}
