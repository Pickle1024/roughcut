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

export type ValidatedVideoAnchor = {
  timeSec: number;
  endTimeSec: number | null;
};

// Exact range of a selected passage: element paths + offsets into each element's
// textContent. Versions are immutable files, so this rebuilds the highlight
// deterministically without searching for the text.
export type AnchorRange = {
  startPath: string;
  startOffset: number;
  endPath: string;
  endOffset: number;
};

export const MAX_ANCHOR_RANGE_TEXT = 500;
const MAX_RANGE_OFFSET = 1_000_000;

export type ClientComment = {
  id: string;
  authorName: string;
  body: string;
  anchor: {
    path: string;
    text: string;
    xPct: number;
    yPct: number;
    timeSec: number | null;
    endTimeSec: number | null;
    range: AnchorRange | null;
  };
  drawing: unknown;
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

const MAX_TIME_SEC = 86400;
const DURATION_SLACK_SEC = 0.25;

// Shape and bounds only: the start/end order across different elements is not
// compared — the iframe resolves both positions and collapses impossible ranges.
export function parseSelection(raw: unknown): { range: AnchorRange; text: string } | null {
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;
  const startPath = asString(s.startPath, 500);
  const endPath = asString(s.endPath, 500);
  const startOffset = asNumber(s.startOffset);
  const endOffset = asNumber(s.endOffset);
  const text = asString(s.text, MAX_ANCHOR_RANGE_TEXT);
  if (!startPath || !endPath || !text) return null;
  if (startPath.split(">").length > 64 || endPath.split(">").length > 64) return null;
  if (startOffset === null || endOffset === null) return null;
  if (!Number.isInteger(startOffset) || !Number.isInteger(endOffset)) return null;
  if (startOffset < 0 || startOffset > MAX_RANGE_OFFSET) return null;
  if (endOffset < 0 || endOffset > MAX_RANGE_OFFSET) return null;
  return { range: { startPath, startOffset, endPath, endOffset }, text };
}

export function parseVideoAnchor(raw: unknown): ValidatedVideoAnchor | null {
  if (typeof raw !== "object" || raw === null) return null;
  const a = raw as Record<string, unknown>;
  const timeSec = asNumber(a.timeSec);
  if (timeSec === null || timeSec < 0 || timeSec > MAX_TIME_SEC) return null;
  let endTimeSec: number | null = null;
  if (a.endTimeSec !== undefined && a.endTimeSec !== null) {
    const end = asNumber(a.endTimeSec);
    if (end === null || end <= timeSec || end > MAX_TIME_SEC) return null;
    endTimeSec = end;
  }
  return { timeSec, endTimeSec };
}

export function validateVideoAnchor(
  anchor: ValidatedVideoAnchor,
  durationSec: number | null
): boolean {
  if (durationSec === null) return true;
  return (
    anchor.timeSec <= durationSec + DURATION_SLACK_SEC &&
    (anchor.endTimeSec === null || anchor.endTimeSec <= durationSec + DURATION_SLACK_SEC)
  );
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
      timeSec: comment.timeSec,
      endTimeSec: comment.endTimeSec,
      range: (comment.anchorRange as AnchorRange | null) ?? null,
    },
    drawing: comment.drawing ?? null,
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

export const DRAWING_COLORS = ["#ff3b30", "#ff9500", "#ffd60a", "#34c759", "#0a84ff", "#ffffff"] as const;
export const MAX_DRAWING_STROKES = 12;
export const MAX_STROKE_POINTS = 500;
export const MAX_DRAWING_BYTES = 32 * 1024;

export type DrawingBrush = "rect" | "arrow" | "freehand";
export type DrawingPoint = { x: number; y: number };
export type DrawingStroke = { brush: DrawingBrush; color: string; points: DrawingPoint[] };
export type Drawing = { strokes: DrawingStroke[] };

const DRAWING_BRUSHES: readonly DrawingBrush[] = ["rect", "arrow", "freehand"];

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export type DrawingParseResult = { ok: true; drawing: Drawing | null } | { ok: false };

export function parseDrawing(raw: unknown): DrawingParseResult {
  if (raw === undefined || raw === null) return { ok: true, drawing: null };
  if (typeof raw !== "object") return { ok: false };
  const strokesRaw = (raw as { strokes?: unknown }).strokes;
  if (!Array.isArray(strokesRaw)) return { ok: false };
  if (strokesRaw.length === 0) return { ok: true, drawing: null };
  if (strokesRaw.length > MAX_DRAWING_STROKES) return { ok: false };
  const strokes: DrawingStroke[] = [];
  for (const s of strokesRaw) {
    if (typeof s !== "object" || s === null) return { ok: false };
    const stroke = s as Record<string, unknown>;
    const brush = stroke.brush;
    const color = stroke.color;
    const pointsRaw = stroke.points;
    if (typeof brush !== "string" || !DRAWING_BRUSHES.includes(brush as DrawingBrush)) return { ok: false };
    if (typeof color !== "string" || !DRAWING_COLORS.some((c) => c === color)) return { ok: false };
    if (!Array.isArray(pointsRaw)) return { ok: false };
    const min = 2;
    const max = brush === "freehand" ? MAX_STROKE_POINTS : 2;
    if (pointsRaw.length < min || pointsRaw.length > max) return { ok: false };
    const points: DrawingPoint[] = [];
    for (const p of pointsRaw) {
      if (typeof p !== "object" || p === null) return { ok: false };
      const x = asNumber((p as Record<string, unknown>).x);
      const y = asNumber((p as Record<string, unknown>).y);
      if (x === null || y === null || x < 0 || x > 100 || y < 0 || y > 100) return { ok: false };
      points.push({ x: round2(x), y: round2(y) });
    }
    strokes.push({ brush: brush as DrawingBrush, color, points });
  }
  const drawing: Drawing = { strokes };
  if (JSON.stringify(drawing).length > MAX_DRAWING_BYTES) return { ok: false };
  return { ok: true, drawing };
}

// Keep the shape: drop every other interior point until the count fits, first/last always kept.
export function decimatePoints(points: DrawingPoint[], target: number): DrawingPoint[] {
  let pts = points;
  while (pts.length > target) {
    const next: DrawingPoint[] = [pts[0]];
    for (let i = 1; i < pts.length - 1; i += 2) next.push(pts[i]);
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts;
}

export function drawingByteSize(strokes: DrawingStroke[]): number {
  return JSON.stringify({ strokes }).length;
}

// Append one stroke under the caps: max strokes, max points per stroke, max total bytes.
// Over-budget strokes are thinned automatically (never an error); a stroke past the stroke
// count cap is ignored so the oldest strokes survive.
export function commitDrawingStroke(prev: DrawingStroke[], stroke: DrawingStroke): DrawingStroke[] {
  if (prev.length >= MAX_DRAWING_STROKES) return prev;
  let next: DrawingStroke[] = [
    ...prev,
    stroke.brush === "freehand" && stroke.points.length > MAX_STROKE_POINTS
      ? { ...stroke, points: decimatePoints(stroke.points, MAX_STROKE_POINTS) }
      : stroke,
  ];
  while (drawingByteSize(next) > MAX_DRAWING_BYTES) {
    let thinned = false;
    next = next.map((s) => {
      if (s.brush === "freehand" && s.points.length > 8) {
        thinned = true;
        return { ...s, points: decimatePoints(s.points, Math.max(Math.floor(s.points.length / 2), 8)) };
      }
      return s;
    });
    if (!thinned) break;
  }
  return next;
}
