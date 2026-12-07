import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import { PROJECT_INCLUDE, newShareToken, shareUrl, shapeProject, validateName } from "@/lib/projects";

export async function GET(request: Request): Promise<Response> {
  if (!verifyEditor(request)) {
    apiLog("/api/projects", "GET", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  const projects = await prisma.project.findMany({
    orderBy: { createdAt: "desc" },
    include: PROJECT_INCLUDE,
  });
  apiLog("/api/projects", "GET", 200, `${projects.length} project(s)`);
  return Response.json({ projects: projects.map(shapeProject) });
}

export async function POST(request: Request): Promise<Response> {
  if (!verifyEditor(request)) {
    apiLog("/api/projects", "POST", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    apiLog("/api/projects", "POST", 400, "invalid json");
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const name = validateName((raw as { name?: unknown })?.name);
  if (!name) {
    apiLog("/api/projects", "POST", 400, "invalid name");
    return Response.json({ status: "validation_error" }, { status: 400 });
  }
  const token = newShareToken();
  const created = await prisma.project.create({
    data: { name, shareToken: token },
    include: PROJECT_INCLUDE,
  });
  apiLog("/api/projects", "POST", 201, "created");
  return Response.json(
    { ...shapeProject(created), shareUrl: shareUrl(new URL(request.url).origin, token) },
    { status: 201 }
  );
}
