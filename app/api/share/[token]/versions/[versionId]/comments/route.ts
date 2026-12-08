import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import {
  parseAnchor,
  parseDrawing,
  parseSelection,
  parseVideoAnchor,
  toClientComment,
  validateAuthorName,
  validateBody,
  validateVideoAnchor,
  type AnchorRange,
} from "@/lib/comments";
import { clientTokenFromRequest, hashClientToken } from "@/lib/token";
import type { Drawing } from "@/lib/comments";

type RouteProps = {
  params: Promise<{ token: string; versionId: string }>;
};

async function loadShareVersion(token: string, versionId: string) {
  const project = await prisma.project.findUnique({
    where: { shareToken: token },
    select: { id: true },
  });
  if (!project) return null;
  const version = await prisma.version.findUnique({
    where: { id: versionId },
    include: {
      deliverable: { select: { format: true, projectId: true, project: { select: { id: true } } } },
      _count: { select: { comments: true } },
    },
  });
  if (!version || version.deliverable.project.id !== project.id) return null;
  return version;
}

export async function GET(request: Request, { params }: RouteProps): Promise<Response> {
  const { token, versionId } = await params;
  const version = await loadShareVersion(token, versionId);
  if (!version) {
    apiLog("/api/share/:token/versions/:id/comments", "GET", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  const rawToken = clientTokenFromRequest(request);
  const tokenHash = rawToken ? hashClientToken(rawToken) : null;
  const comments = await prisma.comment.findMany({
    where: { versionId: version.id },
    orderBy: { createdAt: "asc" },
  });
  apiLog("/api/share/:token/versions/:id/comments", "GET", 200, `${comments.length} comment(s)`);
  return Response.json({
    comments: comments.map((c) => toClientComment(c, tokenHash !== null && c.authorTokenHash === tokenHash)),
  });
}

export async function POST(request: Request, { params }: RouteProps): Promise<Response> {
  const { token, versionId } = await params;
  const rawToken = clientTokenFromRequest(request);
  if (!rawToken) {
    apiLog("/api/share/:token/versions/:id/comments", "POST", 400, "missing client token");
    return Response.json({ status: "invalid_token" }, { status: 400 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    apiLog("/api/share/:token/versions/:id/comments", "POST", 400, "invalid json");
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const authorName = validateAuthorName(body.authorName);
  const text = validateBody(body.body);
  if (!authorName || !text) {
    apiLog("/api/share/:token/versions/:id/comments", "POST", 400, "validation error");
    return Response.json({ status: "validation_error" }, { status: 400 });
  }

  const version = await loadShareVersion(token, versionId);
  if (!version) {
    apiLog("/api/share/:token/versions/:id/comments", "POST", 404);
    return Response.json({ status: "not_found" }, { status: 404 });
  }
  const format = version.deliverable.format;

  let anchorData: {
    anchorPath?: string;
    anchorText?: string;
    anchorX?: number;
    anchorY?: number;
    anchorRange?: AnchorRange;
    timeSec?: number;
    endTimeSec?: number | null;
    drawing?: Drawing;
  };
  if (format === "TEXT" || format === "HTML") {
    if (body.drawing !== undefined && body.drawing !== null) {
      apiLog("/api/share/:token/versions/:id/comments", "POST", 400, "drawing on non-video comment");
      return Response.json({ status: "drawing_not_supported" }, { status: 400 });
    }
    if (body.anchor === undefined || body.anchor === null) {
      // General comment on the whole version: no anchor fields at all.
      anchorData = {};
    } else if (
      typeof body.anchor === "object" &&
      body.anchor !== null &&
      (body.anchor as Record<string, unknown>).selection !== undefined
    ) {
      // Comment on a selected passage: exact range, quote kept for verification.
      const parsed = parseSelection((body.anchor as Record<string, unknown>).selection);
      if (!parsed) {
        apiLog("/api/share/:token/versions/:id/comments", "POST", 400, "invalid selection anchor");
        return Response.json({ status: "invalid_anchor" }, { status: 400 });
      }
      anchorData = { anchorText: parsed.text, anchorRange: parsed.range };
    } else {
      const parsed = parseAnchor(body.anchor);
      if (!parsed) {
        apiLog("/api/share/:token/versions/:id/comments", "POST", 400, "anchor does not match format");
        return Response.json({ status: "invalid_anchor" }, { status: 400 });
      }
      anchorData = {
        anchorPath: parsed.path,
        anchorText: parsed.text,
        anchorX: parsed.xPct,
        anchorY: parsed.yPct,
      };
    }
  } else {
    const drawing = parseDrawing(body.drawing);
    if (!drawing.ok) {
      apiLog("/api/share/:token/versions/:id/comments", "POST", 400, "invalid drawing");
      return Response.json({ status: "invalid_drawing" }, { status: 400 });
    }
    if (body.anchor === undefined || body.anchor === null) {
      if (drawing.drawing) {
        apiLog("/api/share/:token/versions/:id/comments", "POST", 400, "drawing without a time anchor");
        return Response.json({ status: "drawing_needs_anchor" }, { status: 400 });
      }
      // General comment on the whole version: no time fields at all.
      anchorData = {};
    } else {
      const parsed = parseVideoAnchor(body.anchor);
      if (!parsed || !validateVideoAnchor(parsed, version.durationSec)) {
        apiLog("/api/share/:token/versions/:id/comments", "POST", 400, "anchor does not match format");
        return Response.json({ status: "invalid_anchor" }, { status: 400 });
      }
      anchorData = { timeSec: parsed.timeSec, endTimeSec: parsed.endTimeSec };
      if (drawing.drawing) anchorData.drawing = drawing.drawing;
    }
  }

  const archived = await prisma.version.count({
    where: { deliverableId: version.deliverableId, number: { gt: version.number } },
  });
  if (version.approvedAt !== null || archived > 0) {
    apiLog(
      "/api/share/:token/versions/:id/comments",
      "POST",
      409,
      version.approvedAt !== null ? "version approved" : "version superseded"
    );
    return Response.json({ status: "version_locked" }, { status: 409 });
  }

  const created = await prisma.comment.create({
    data: {
      versionId: version.id,
      authorTokenHash: hashClientToken(rawToken),
      authorName,
      body: text,
      ...anchorData,
    },
  });
  apiLog("/api/share/:token/versions/:id/comments", "POST", 201, "created");
  return Response.json(toClientComment(created, true), { status: 201 });
}
