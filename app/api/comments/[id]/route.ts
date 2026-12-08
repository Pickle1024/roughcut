import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import { toClientComment } from "@/lib/comments";

type RouteProps = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, { params }: RouteProps): Promise<Response> {
  const { id } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/comments/:id", "PATCH", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    apiLog("/api/comments/:id", "PATCH", 400, "invalid json");
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const resolved = (raw as { resolved?: unknown })?.resolved;
  if (typeof resolved !== "boolean") {
    apiLog("/api/comments/:id", "PATCH", 400, "validation error");
    return Response.json({ status: "validation_error" }, { status: 400 });
  }
  const updated = await prisma.comment
    .update({
      where: { id },
      data: { resolvedAt: resolved ? new Date() : null },
    })
    .catch(() => null);
  if (!updated) {
    apiLog("/api/comments/:id", "PATCH", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  apiLog("/api/comments/:id", "PATCH", 200, resolved ? "resolved" : "reopened");
  return Response.json(toClientComment(updated, false));
}
