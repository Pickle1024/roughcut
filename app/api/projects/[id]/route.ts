import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import { deleteProjectDir } from "@/lib/storage";
import { PROJECT_INCLUDE, findProject, shapeProject, validateName } from "@/lib/projects";

type ProjectIdRouteProps = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, { params }: ProjectIdRouteProps): Promise<Response> {
  const { id } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/projects/:id", "GET", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  const project = await findProject(id);
  if (!project) {
    apiLog("/api/projects/:id", "GET", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  apiLog("/api/projects/:id", "GET", 200);
  return Response.json({ project: shapeProject(project) });
}

export async function PATCH(request: Request, { params }: ProjectIdRouteProps): Promise<Response> {
  const { id } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/projects/:id", "PATCH", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    apiLog("/api/projects/:id", "PATCH", 400, "invalid json");
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const name = validateName((raw as { name?: unknown })?.name);
  if (!name) {
    apiLog("/api/projects/:id", "PATCH", 400, "invalid name");
    return Response.json({ status: "validation_error" }, { status: 400 });
  }
  const updated = await prisma.project
    .update({ where: { id }, data: { name }, include: PROJECT_INCLUDE })
    .catch(() => null);
  if (!updated) {
    apiLog("/api/projects/:id", "PATCH", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  apiLog("/api/projects/:id", "PATCH", 200, "renamed");
  return Response.json({ project: shapeProject(updated) });
}

export async function DELETE(request: Request, { params }: ProjectIdRouteProps): Promise<Response> {
  const { id } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/projects/:id", "DELETE", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  const deleted = await prisma.project.delete({ where: { id } }).catch(() => null);
  if (!deleted) {
    apiLog("/api/projects/:id", "DELETE", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  try {
    await deleteProjectDir(id);
    apiLog("/api/projects/:id", "DELETE", 204, "files removed");
  } catch {
    apiLog("/api/projects/:id", "DELETE", 204, "orphan files left (cleanup failed)");
  }
  return new Response(null, { status: 204 });
}
