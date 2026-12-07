import { randomUUID } from "node:crypto";
import { addSpikeComment, listSpikeComments, type Anchor, type SpikeComment } from "@/lib/spike-store";

function asString(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseAnchor(raw: unknown): Anchor | null {
  if (typeof raw !== "object" || raw === null) return null;
  const a = raw as Record<string, unknown>;
  const path = asString(a.path, 500);
  const text = asString(a.text, 200);
  const xPct = asNumber(a.xPct);
  const yPct = asNumber(a.yPct);
  if (!path || xPct === null || yPct === null) return null;
  if (path.split(">").length > 64) return null;
  if (xPct < 0 || xPct > 100 || yPct < 0 || yPct > 100) return null;
  const rectRaw = typeof a.rect === "object" && a.rect !== null ? (a.rect as Record<string, unknown>) : {};
  const left = asNumber(rectRaw.left);
  const top = asNumber(rectRaw.top);
  const width = asNumber(rectRaw.width);
  const height = asNumber(rectRaw.height);
  if (left === null || top === null || width === null || height === null || width < 0 || height < 0) {
    return null;
  }
  return { path, text, xPct, yPct, rect: { left, top, width, height } };
}

export async function GET(): Promise<Response> {
  return Response.json(listSpikeComments());
}

export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ status: "invalid_json" }, { status: 400 });
  }
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const authorName = asString(body.authorName, 60);
  const text = asString(body.body, 2000);
  const anchor = parseAnchor(body.anchor);
  if (!authorName || !text || !anchor) {
    return Response.json({ status: "validation_error" }, { status: 400 });
  }
  const comment: SpikeComment = {
    id: randomUUID(),
    authorName,
    body: text,
    anchor,
    createdAt: new Date().toISOString(),
  };
  addSpikeComment(comment);
  return Response.json(comment, { status: 201 });
}
