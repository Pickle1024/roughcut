import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import { deleteVersionFiles } from "@/lib/storage";
import { normalizePositions, validateDeliverableName } from "@/lib/projects";

type RouteProps = {
  params: Promise<{ id: string; deliverableId: string }>;
};

async function loadDeliverable(projectId: string, deliverableId: string) {
  return prisma.deliverable.findFirst({
    where: { id: deliverableId, projectId },
    include: { versions: { select: { filePath: true } } },
  });
}

export async function PATCH(request: Request, { params }: RouteProps): Promise<Response> {
  const { id, deliverableId } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/projects/:id/deliverables/:id", "PATCH", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    apiLog("/api/projects/:id/deliverables/:id", "PATCH", 400, "invalid json");
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if ("format" in body) {
    apiLog("/api/projects/:id/deliverables/:id", "PATCH", 400, "format is immutable");
    return Response.json({ status: "format_immutable" }, { status: 400 });
  }
  const existing = await loadDeliverable(id, deliverableId);
  if (!existing) {
    apiLog("/api/projects/:id/deliverables/:id", "PATCH", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }

  let data: { name?: string } = {};
  if ("name" in body) {
    const name = validateDeliverableName(body.name);
    if (!name) {
      apiLog("/api/projects/:id/deliverables/:id", "PATCH", 400, "invalid name");
      return Response.json({ status: "validation_error" }, { status: 400 });
    }
    data.name = name;
  }
  const move = body.move;
  if (move !== undefined && move !== "up" && move !== "down") {
    apiLog("/api/projects/:id/deliverables/:id", "PATCH", 400, "invalid move");
    return Response.json({ status: "validation_error" }, { status: 400 });
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (move) {
        const siblings = await tx.deliverable.findMany({
          where: { projectId: id },
          orderBy: { position: "asc" },
          select: { id: true, position: true },
        });
        const index = siblings.findIndex((d) => d.id === deliverableId);
        const target = move === "up" ? index - 1 : index + 1;
        if (target < 0 || target >= siblings.length) {
          return null;
        }
        const other = siblings[target];
        await tx.deliverable.update({
          where: { id: existing.id },
          data: { position: other.position },
        });
        await tx.deliverable.update({
          where: { id: other.id },
          data: { position: existing.position },
        });
      }
      return tx.deliverable.update({ where: { id: existing.id }, data, include: { versions: true } });
    });
    if (!updated) {
      apiLog("/api/projects/:id/deliverables/:id", "PATCH", 400, "cannot move further");
      return Response.json({ status: "cannot_move" }, { status: 400 });
    }
    apiLog("/api/projects/:id/deliverables/:id", "PATCH", 200);
    return Response.json({ deliverable: { id: updated.id, name: updated.name, format: updated.format, position: updated.position } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      apiLog("/api/projects/:id/deliverables/:id", "PATCH", 409, "duplicate name");
      return Response.json({ status: "duplicate_name" }, { status: 409 });
    }
    throw error;
  }
}

export async function DELETE(request: Request, { params }: RouteProps): Promise<Response> {
  const { id, deliverableId } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/projects/:id/deliverables/:id", "DELETE", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  const existing = await loadDeliverable(id, deliverableId);
  if (!existing) {
    apiLog("/api/projects/:id/deliverables/:id", "DELETE", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  const filePaths = existing.versions.map((v) => v.filePath);
  await prisma.$transaction(async (tx) => {
    await tx.deliverable.delete({ where: { id: existing.id } });
    await normalizePositions(id, tx);
  });
  await deleteVersionFiles(filePaths);
  apiLog("/api/projects/:id/deliverables/:id", "DELETE", 204, `${filePaths.length} file(s) removed`);
  return new Response(null, { status: 204 });
}
