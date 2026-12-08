import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import { findProject } from "@/lib/projects";

type RouteProps = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, { params }: RouteProps): Promise<Response> {
  const { id } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/projects/:id/comments", "GET", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  const project = await findProject(id);
  if (!project) {
    apiLog("/api/projects/:id/comments", "GET", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  const url = new URL(request.url);
  const versionId = url.searchParams.get("versionId");
  const status = url.searchParams.get("status");
  const where = {
    version: { deliverable: { projectId: project.id } },
    ...(versionId ? { versionId } : {}),
    ...(status === "unresolved" ? { resolvedAt: null } : {}),
    ...(status === "resolved" ? { NOT: { resolvedAt: null } } : {}),
  };
  const comments = await prisma.comment.findMany({
    where,
    orderBy: { createdAt: "asc" },
    include: { version: { include: { deliverable: { select: { format: true } } } } },
  });
  apiLog("/api/projects/:id/comments", "GET", 200, `${comments.length} comment(s)`);
  return Response.json({
    comments: comments.map((c) => ({
      id: c.id,
      versionId: c.versionId,
      versionNumber: c.version.number,
      format: c.version.deliverable.format,
      authorName: c.authorName,
      body: c.body,
      anchor: {
        path: c.anchorPath ?? "",
        text: c.anchorText ?? "",
        xPct: c.anchorX ?? 50,
        yPct: c.anchorY ?? 50,
        timeSec: c.timeSec,
        endTimeSec: c.endTimeSec,
        range: (c.anchorRange as { startPath: string; startOffset: number; endPath: string; endOffset: number } | null) ?? null,
      },
      drawing: c.drawing ?? null,
      resolved: c.resolvedAt !== null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),
  });
}
