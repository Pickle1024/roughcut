import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import { sanitizeOriginalName, writeVersionFile, deleteVersionFile } from "@/lib/storage";
import { findProject } from "@/lib/projects";

const MAX_OUTLINE_BYTES = 2 * 1024 * 1024;
const KIND_MAP: Record<string, "OUTLINE"> = { outline: "OUTLINE" };

type RouteProps = {
  params: Promise<{ id: string; kind: string }>;
};

export async function POST(request: Request, { params }: RouteProps): Promise<Response> {
  const { id, kind } = await params;
  if (!verifyEditor(request)) {
    apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  const dbKind = KIND_MAP[kind.toLowerCase()];
  if (!dbKind) {
    apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 400, "kind not supported yet");
    return Response.json({ status: "kind_not_supported" }, { status: 400 });
  }
  const project = await findProject(id);
  if (!project) {
    apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 400, "invalid form");
    return Response.json({ status: "invalid_form" }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 400, "file field missing");
    return Response.json({ status: "file_missing" }, { status: 400 });
  }

  const originalName = sanitizeOriginalName(file.name || "upload.md");
  if (!/\.(md|markdown)$/i.test(originalName)) {
    apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 400, "bad extension");
    return Response.json({ status: "bad_extension" }, { status: 400 });
  }
  if (file.size > MAX_OUTLINE_BYTES) {
    apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 413);
    return Response.json({ status: "too_large" }, { status: 413 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const markdown = buffer.toString("utf8").replace(/^\uFEFF/, "");
  if (!markdown.trim()) {
    apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 400, "empty file");
    return Response.json({ status: "empty_file" }, { status: 400 });
  }

  const filePath = await writeVersionFile(id, ".md", Buffer.from(markdown, "utf8"));
  try {
    const version = await prisma.$transaction(async (tx) => {
      const deliverable = await tx.deliverable.upsert({
        where: { projectId_kind: { projectId: id, kind: dbKind } },
        create: { projectId: id, kind: dbKind },
        update: {},
      });
      const maxNumber = await tx.version.aggregate({
        where: { deliverableId: deliverable.id },
        _max: { number: true },
      });
      return tx.version.create({
        data: {
          number: (maxNumber._max.number ?? 0) + 1,
          fileName: originalName,
          filePath,
          byteSize: buffer.byteLength,
          deliverableId: deliverable.id,
        },
      });
    });
    apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 201, `${dbKind} v${version.number}`);
    return Response.json(
      {
        version: {
          id: version.id,
          number: version.number,
          fileName: version.fileName,
          byteSize: version.byteSize,
          createdAt: version.createdAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    await deleteVersionFile(filePath).catch(() => {});
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      apiLog("/api/projects/:id/deliverables/:kind/versions", "POST", 409, "version conflict");
      return Response.json({ status: "version_conflict" }, { status: 409 });
    }
    throw error;
  }
}
