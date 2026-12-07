import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { findVersionWithProject, serveVersionFile } from "@/lib/version-file";

type RouteProps = {
  params: Promise<{ token: string; versionId: string }>;
};

export async function GET(request: Request, { params }: RouteProps): Promise<Response> {
  const { token, versionId } = await params;
  const project = await prisma.project.findUnique({ where: { shareToken: token }, select: { id: true } });
  if (!project) {
    apiLog("/api/share/:token/versions/:id/file", "GET", 404);
    return new Response("not found", { status: 404 });
  }
  const version = await findVersionWithProject(versionId);
  if (!version || version.deliverable.project.id !== project.id) {
    apiLog("/api/share/:token/versions/:id/file", "GET", 404);
    return new Response("not found", { status: 404 });
  }
  const response = await serveVersionFile(version, request.headers.get("range"));
  apiLog("/api/share/:token/versions/:id/file", "GET", response.status, version.deliverable.format.toLowerCase());
  return response;
}
