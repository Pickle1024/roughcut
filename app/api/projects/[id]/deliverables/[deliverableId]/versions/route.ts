import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import { sanitizeOriginalName, writeVersionFile, deleteVersionFile } from "@/lib/storage";
import { validateNote } from "@/lib/projects";
import { checkExternalLinks } from "@/lib/link-check";
import { parseMp4DurationSec, parseMp4VideoCodec } from "@/lib/video-meta";

type FormatRule = {
  extension: string;
  maxBytes: number;
};

const MULTIPART_OVERHEAD_BYTES = 128 * 1024;

const FORMAT_RULES: Record<string, FormatRule> = {
  TEXT: { extension: ".md", maxBytes: 2 * 1024 * 1024 },
  HTML: { extension: ".html", maxBytes: 25 * 1024 * 1024 },
  VIDEO: { extension: ".mp4", maxBytes: 200 * 1024 * 1024 },
};

type RouteProps = {
  params: Promise<{ id: string; deliverableId: string }>;
};

export async function POST(request: Request, { params }: RouteProps): Promise<Response> {
  const { id, deliverableId } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 401);
    return Response.json({ status: "unauthorized" }, { status: 401 });
  }
  const deliverable = await prisma.deliverable.findFirst({
    where: { id: deliverableId, projectId: id },
  });
  if (!deliverable) {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  const rule = FORMAT_RULES[deliverable.format];
  if (!rule) {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 400, "format not supported yet");
    return Response.json({ status: "format_not_supported" }, { status: 400 });
  }
  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > rule.maxBytes + MULTIPART_OVERHEAD_BYTES) {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 413, "declared too large");
    return Response.json({ status: "too_large" }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 400, "invalid form");
    return Response.json({ status: "invalid_form" }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 400, "file field missing");
    return Response.json({ status: "file_missing" }, { status: 400 });
  }
  const note = validateNote(form.get("note"));
  if (form.get("note") !== null && note === null) {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 400, "invalid note");
    return Response.json({ status: "invalid_note" }, { status: 400 });
  }

  const originalName = sanitizeOriginalName(file.name || `upload${rule.extension}`);
  if (!new RegExp(`\\${rule.extension}$`, "i").test(originalName)) {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 400, "bad extension");
    return Response.json({ status: "bad_extension" }, { status: 400 });
  }
  if (file.size > rule.maxBytes) {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 413);
    return Response.json({ status: "too_large" }, { status: 413 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.byteLength === 0) {
    apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 400, "empty file");
    return Response.json({ status: "empty_file" }, { status: 400 });
  }

  let warnings: string[] = [];
  let data: Buffer;
  let durationSec: number | null = null;
  if (deliverable.format === "VIDEO") {
    if (buffer.subarray(4, 8).toString("latin1") !== "ftyp") {
      apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 400, "not mp4");
      return Response.json({ status: "not_mp4" }, { status: 400 });
    }
    const codec = parseMp4VideoCodec(buffer);
    if (codec !== "avc1") {
      apiLog(
        "/api/projects/:id/deliverables/:id/versions",
        "POST",
        400,
        `unsupported codec: ${codec ?? "none"}`
      );
      return Response.json({ status: "codec_unsupported" }, { status: 400 });
    }
    data = buffer;
    durationSec = parseMp4DurationSec(buffer);
  } else {
    let content: string;
    if (deliverable.format === "TEXT") {
      content = buffer.toString("utf8").replace(/^\uFEFF/, "");
      if (!content.trim()) {
        apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 400, "empty file");
        return Response.json({ status: "empty_file" }, { status: 400 });
      }
    } else {
      content = buffer.toString("utf8").replace(/^\uFEFF/, "");
      if (!/<html[\s>]|<!doctype\s+html/i.test(content)) {
        apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 400, "not html");
        return Response.json({ status: "not_html" }, { status: 400 });
      }
      const check = checkExternalLinks(content);
      if (check.blocked.length > 0) {
        apiLog(
          "/api/projects/:id/deliverables/:id/versions",
          "POST",
          422,
          `${check.blocked.length} external link(s)`
        );
        return Response.json({ status: "external_links", urls: check.blocked }, { status: 422 });
      }
      warnings = check.warnings;
    }
    data = Buffer.from(content, "utf8");
  }

  const filePath = await writeVersionFile(id, rule.extension, data);
  try {
    const version = await prisma.$transaction(async (tx) => {
      const maxNumber = await tx.version.aggregate({
        where: { deliverableId: deliverable.id },
        _max: { number: true },
      });
      return tx.version.create({
        data: {
          number: (maxNumber._max.number ?? 0) + 1,
          fileName: originalName,
          filePath,
          byteSize: data.byteLength,
          note,
          durationSec,
          deliverableId: deliverable.id,
        },
      });
    });
    apiLog(
      "/api/projects/:id/deliverables/:id/versions",
      "POST",
      201,
      `${deliverable.format.toLowerCase()} v${version.number}${durationSec !== null ? ` ${durationSec.toFixed(1)}s` : ""}`
    );
    return Response.json(
      {
        version: {
          id: version.id,
          number: version.number,
          fileName: version.fileName,
          byteSize: version.byteSize,
          note: version.note,
          durationSec: version.durationSec,
          createdAt: version.createdAt.toISOString(),
        },
        warnings,
      },
      { status: 201 }
    );
  } catch (error) {
    await deleteVersionFile(filePath).catch(() => {});
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      apiLog("/api/projects/:id/deliverables/:id/versions", "POST", 409, "version conflict");
      return Response.json({ status: "version_conflict" }, { status: 409 });
    }
    throw error;
  }
}
