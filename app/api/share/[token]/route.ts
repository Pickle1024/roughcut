import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { PROJECT_INCLUDE, shapeSharePayload } from "@/lib/projects";

type RouteProps = {
  params: Promise<{ token: string }>;
};

export async function GET(_request: Request, { params }: RouteProps): Promise<Response> {
  const { token } = await params;
  const project = await prisma.project.findUnique({
    where: { shareToken: token },
    include: PROJECT_INCLUDE,
  });
  if (!project) {
    apiLog("/api/share/:token", "GET", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  apiLog("/api/share/:token", "GET", 200, `${project.deliverables.length} deliverable(s)`);
  return Response.json(shapeSharePayload(project));
}
