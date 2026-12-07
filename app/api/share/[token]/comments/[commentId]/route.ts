import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { parseDrawing, toClientComment, validateBody, type Drawing } from "@/lib/comments";
import { clientTokenFromRequest, hashClientToken } from "@/lib/token";

type RouteProps = {
  params: Promise<{ token: string; commentId: string }>;
};

async function loadOwnComment(token: string, commentId: string, rawToken: string) {
  const project = await prisma.project.findUnique({
    where: { shareToken: token },
    select: { id: true },
  });
  if (!project) return null;
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    include: { version: { include: { deliverable: { select: { format: true, projectId: true } } } } },
  });
  if (!comment || comment.version.deliverable.projectId !== project.id) return null;
  if (comment.authorTokenHash !== hashClientToken(rawToken)) return null;
  return comment;
}

export async function PATCH(request: Request, { params }: RouteProps): Promise<Response> {
  const { token, commentId } = await params;
  const rawToken = clientTokenFromRequest(request);
  if (!rawToken) {
    apiLog("/api/share/:token/comments/:id", "PATCH", 400, "missing client token");
    return Response.json({ status: "invalid_token" }, { status: 400 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    apiLog("/api/share/:token/comments/:id", "PATCH", 400, "invalid json");
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const parsed = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const body = validateBody(parsed.body);
  if (!body) {
    apiLog("/api/share/:token/comments/:id", "PATCH", 400, "validation error");
    return Response.json({ status: "validation_error" }, { status: 400 });
  }
  const comment = await loadOwnComment(token, commentId, rawToken);
  if (!comment) {
    apiLog("/api/share/:token/comments/:id", "PATCH", 404, "not found or not theirs");
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  if (comment.resolvedAt !== null) {
    apiLog("/api/share/:token/comments/:id", "PATCH", 409, "comment resolved");
    return Response.json({ status: "comment_resolved" }, { status: 409 });
  }
  const archived = await prisma.version.count({
    where: { deliverableId: comment.version.deliverableId, number: { gt: comment.version.number } },
  });
  if (comment.version.approvedAt !== null || archived > 0) {
    apiLog("/api/share/:token/comments/:id", "PATCH", 409, "version locked");
    return Response.json({ status: "version_locked" }, { status: 409 });
  }

  const data: { body: string; drawing?: Drawing | typeof Prisma.DbNull } = { body };
  const format = comment.version.deliverable.format;
  if (parsed.drawing !== undefined) {
    if (format !== "VIDEO") {
      if (parsed.drawing !== null) {
        apiLog("/api/share/:token/comments/:id", "PATCH", 400, "drawing on non-video comment");
        return Response.json({ status: "drawing_not_supported" }, { status: 400 });
      }
    } else {
      const drawing = parseDrawing(parsed.drawing);
      if (!drawing.ok) {
        apiLog("/api/share/:token/comments/:id", "PATCH", 400, "invalid drawing");
        return Response.json({ status: "invalid_drawing" }, { status: 400 });
      }
      data.drawing = drawing.drawing ?? Prisma.DbNull;
    }
  }

  const updated = await prisma.comment.update({ where: { id: comment.id }, data });
  apiLog("/api/share/:token/comments/:id", "PATCH", 200, "updated");
  return Response.json(toClientComment(updated, true));
}

export async function DELETE(request: Request, { params }: RouteProps): Promise<Response> {
  const { token, commentId } = await params;
  const rawToken = clientTokenFromRequest(request);
  if (!rawToken) {
    apiLog("/api/share/:token/comments/:id", "DELETE", 400, "missing client token");
    return Response.json({ status: "invalid_token" }, { status: 400 });
  }
  const comment = await loadOwnComment(token, commentId, rawToken);
  if (!comment) {
    apiLog("/api/share/:token/comments/:id", "DELETE", 404, "not found or not theirs");
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  if (comment.resolvedAt !== null) {
    apiLog("/api/share/:token/comments/:id", "DELETE", 409, "comment resolved");
    return Response.json({ status: "comment_resolved" }, { status: 409 });
  }
  const archived = await prisma.version.count({
    where: { deliverableId: comment.version.deliverableId, number: { gt: comment.version.number } },
  });
  if (comment.version.approvedAt !== null || archived > 0) {
    apiLog("/api/share/:token/comments/:id", "DELETE", 409, "version locked");
    return Response.json({ status: "version_locked" }, { status: 409 });
  }
  await prisma.comment.delete({ where: { id: comment.id } });
  apiLog("/api/share/:token/comments/:id", "DELETE", 204, "deleted");
  return new Response(null, { status: 204 });
}
