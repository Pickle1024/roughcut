import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { clientTokenFromRequest, hashClientToken } from "@/lib/token";
import { validateAuthorName } from "@/lib/comments";

type RouteProps = {
  params: Promise<{ token: string; versionId: string }>;
};

export async function POST(request: Request, { params }: RouteProps): Promise<Response> {
  const { token, versionId } = await params;
  const rawToken = clientTokenFromRequest(request);
  if (!rawToken) {
    apiLog("/api/share/:token/versions/:id/approve", "POST", 400, "missing client token");
    return Response.json({ status: "invalid_token" }, { status: 400 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    apiLog("/api/share/:token/versions/:id/approve", "POST", 400, "invalid json");
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const authorName = validateAuthorName((raw as { authorName?: unknown })?.authorName);
  if (!authorName) {
    apiLog("/api/share/:token/versions/:id/approve", "POST", 400, "validation error");
    return Response.json({ status: "validation_error" }, { status: 400 });
  }
  const project = await prisma.project.findUnique({ where: { shareToken: token }, select: { id: true } });
  if (!project) {
    apiLog("/api/share/:token/versions/:id/approve", "POST", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  const version = await prisma.version.findUnique({
    where: { id: versionId },
    include: { deliverable: { select: { projectId: true } } },
  });
  if (!version || version.deliverable.projectId !== project.id) {
    apiLog("/api/share/:token/versions/:id/approve", "POST", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  const archived = await prisma.version.count({
    where: { deliverableId: version.deliverableId, number: { gt: version.number } },
  });
  if (archived > 0) {
    apiLog("/api/share/:token/versions/:id/approve", "POST", 409, "version superseded");
    return Response.json({ status: "not_latest" }, { status: 409 });
  }
  if (version.approvedAt !== null) {
    // Idempotent: approving an approved version changes nothing.
    apiLog("/api/share/:token/versions/:id/approve", "POST", 200, "already approved");
    return Response.json({
      id: version.id,
      number: version.number,
      approvedAt: version.approvedAt.toISOString(),
      approvedByName: version.approvedByName,
    });
  }
  const approved = await prisma.version.update({
    where: { id: version.id },
    data: { approvedAt: new Date(), approvedByName: authorName },
  });
  apiLog(
    "/api/share/:token/versions/:id/approve",
    "POST",
    200,
    `approved by ${hashClientToken(rawToken).slice(0, 8)}`
  );
  return Response.json({
    id: approved.id,
    number: approved.number,
    approvedAt: approved.approvedAt!.toISOString(),
    approvedByName: approved.approvedByName,
  });
}
