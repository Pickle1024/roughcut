import type { Comment } from "@prisma/client";

export type Anchor = {
  path: string;
  text: string;
  xPct: number;
  yPct: number;
  rect: { left: number; top: number; width: number; height: number };
};

export type ValidatedAnchor = {
  path: string;
  text: string;
  xPct: number;
  yPct: number;
};

export type ClientComment = {
  id: string;
  authorName: string;
  body: string;
  anchor: { path: string; text: string; xPct: number; yPct: number };
  resolved: boolean;
  own: boolean;
  createdAt: string;
  updatedAt: string;
};

function asString(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function parseAnchor(raw: unknown): Anchor | null {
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

export function validateAnchorForFormat(anchor: ValidatedAnchor, format: string): boolean {
  if (format === "TEXT" || format === "HTML") {
    return Boolean(anchor.path);
  }
  return false;
}

export function toClientComment(comment: Comment, own: boolean): ClientComment {
  return {
    id: comment.id,
    authorName: comment.authorName,
    body: comment.body,
    anchor: {
      path: comment.anchorPath ?? "",
      text: comment.anchorText ?? "",
      xPct: comment.anchorX ?? 50,
      yPct: comment.anchorY ?? 50,
    },
    resolved: comment.resolvedAt !== null,
    own,
    createdAt: comment.createdAt.toISOString(),
    updatedAt: comment.updatedAt.toISOString(),
  };
}

export function validateBody(value: unknown): string | null {
  const body = asString(value, 2000);
  return body.length >= 1 ? body : null;
}

export function validateAuthorName(value: unknown): string | null {
  const name = asString(value, 60);
  return name.length >= 1 ? name : null;
}
