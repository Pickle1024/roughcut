import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";

type RouteProps = {
  params: Promise<{ id: string; versionId: string }>;
};

export async function POST(request: Request, { params }: RouteProps): Promise<Response> {
  const { id, versionId } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/projects/:id/versions/:id/reopen", "POST", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  const version = await prisma.version.findUnique({
    where: { id: versionId },
    include: { deliverable: { select: { projectId: true } } },
  });
  if (!version || version.deliverable.projectId !== id) {
    apiLog("/api/projects/:id/versions/:id/reopen", "POST", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  const archived = await prisma.version.count({
    where: { deliverableId: version.deliverableId, number: { gt: version.number } },
  });
  if (archived > 0) {
    apiLog("/api/projects/:id/versions/:id/reopen", "POST", 409, "version superseded");
    return Response.json({ status: "not_latest" }, { status: 409 });
  }
  if (version.approvedAt === null) {
    apiLog("/api/projects/:id/versions/:id/reopen", "POST", 409, "not approved");
    return Response.json({ status: "not_approved" }, { status: 409 });
  }
  const reopened = await prisma.version.update({
    where: { id: version.id },
    data: { approvedAt: null, approvedByName: null },
  });
  apiLog("/api/projects/:id/versions/:id/reopen", "POST", 200, "reopened");
  return Response.json({
    id: reopened.id,
    number: reopened.number,
    approvedAt: null,
    approvedByName: null,
  });
}
