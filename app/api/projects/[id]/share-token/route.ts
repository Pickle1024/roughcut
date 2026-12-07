import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import { PROJECT_INCLUDE, newShareToken, shareUrl, shapeProject } from "@/lib/projects";

type ProjectIdRouteProps = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, { params }: ProjectIdRouteProps): Promise<Response> {
  const { id } = await params;
  if (!verifyEditor(request)) {
    apiLog("/api/projects/:id/share-token", "POST", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  const token = newShareToken();
  const updated = await prisma.project
    .update({ where: { id }, data: { shareToken: token }, include: PROJECT_INCLUDE })
    .catch(() => null);
  if (!updated) {
    apiLog("/api/projects/:id/share-token", "POST", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  apiLog("/api/projects/:id/share-token", "POST", 200, "rotated");
  return Response.json({
    ...shapeProject(updated),
    shareUrl: shareUrl(new URL(request.url).origin, token),
  });
}
