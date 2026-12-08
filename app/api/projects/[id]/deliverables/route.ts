import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import {
  MAX_DELIVERABLES,
  findProject,
  validateDeliverableName,
  validateFormat,
} from "@/lib/projects";

type RouteProps = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, { params }: RouteProps): Promise<Response> {
  const { id } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/projects/:id/deliverables", "POST", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    apiLog("/api/projects/:id/deliverables", "POST", 400, "invalid json");
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const name = validateDeliverableName(body.name);
  const format = validateFormat(body.format);
  if (!name || !format) {
    apiLog("/api/projects/:id/deliverables", "POST", 400, "validation error");
    return Response.json({ status: "validation_error" }, { status: 400 });
  }
  const project = await findProject(id);
  if (!project) {
    apiLog("/api/projects/:id/deliverables", "POST", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  if (project.deliverables.length >= MAX_DELIVERABLES) {
    apiLog("/api/projects/:id/deliverables", "POST", 400, "deliverable limit");
    return Response.json({ status: "deliverable_limit" }, { status: 400 });
  }
  const created = await prisma.deliverable
    .create({
      data: {
        name,
        format,
        position: project.deliverables.length,
        projectId: id,
      },
    })
    .catch((error) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
      throw error;
    });
  if (!created) {
    apiLog("/api/projects/:id/deliverables", "POST", 409, "duplicate name");
    return Response.json({ status: "duplicate_name" }, { status: 409 });
  }
  apiLog("/api/projects/:id/deliverables", "POST", 201, `${format.toLowerCase()} "${name}"`);
  return Response.json(
    {
      deliverable: {
        id: created.id,
        name: created.name,
        format: created.format,
        position: created.position,
        versions: [],
        unresolved: 0,
      },
    },
    { status: 201 }
  );
}
