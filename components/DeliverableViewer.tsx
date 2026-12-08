"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AnchorRange, Drawing, DrawingBrush, DrawingPoint, DrawingStroke } from "@/lib/comments";

export type ViewerAnchor = {
  path: string;
  text: string;
  xPct: number;
  yPct: number;
  rect: { left: number; top: number; width: number; height: number };
};

export type PendingSelection = { range: AnchorRange; text: string };

export type ViewerComment = {
  id: string;
  authorName: string;
  body: string;
  anchor: {
    path: string;
    text: string;
    xPct: number;
    yPct: number;
    timeSec?: number | null;
    endTimeSec?: number | null;
    range?: AnchorRange | null;
  };
  drawing?: unknown;
  resolved?: boolean;
};

export function fmtTime(sec: number): string {
  const s = Math.max(Math.round(sec), 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  const ss = String(r).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function parseTimeInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+(\.\d+)?(:\d{1,2}(\.\d+)?)?(:\d{1,2}(\.\d+)?)?$/.test(trimmed)) return null;
  const parts = trimmed.split(":");
  if (parts.length > 3) return null;
  let seconds = 0;
  for (const part of parts) seconds = seconds * 60 + Number(part);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

type Rect = { left: number; top: number; width: number; height: number };

export type PendingTime = { timeSec: number; endTimeSec: number | null };

export type PendingDrawing = {
  strokes: DrawingStroke[];
  brush: DrawingBrush;
  color: string;
  armed: boolean;
  // Set while editing a comment: the second the draft is anchored to. The draft
  // overlay hides while the video is away from it, with a "Back to m:ss" button.
  anchoredSec?: number;
};

const MIN_POINT_DIST = 0.5;
const SEEK_SLACK_SEC = 0.25;
const TIMELINE_DRAG_MIN_SEC = 0.5;

type Props<TComment extends ViewerComment> = {
  fileUrl: string;
  comments: TComment[];
  pending?: ViewerAnchor | null;
  pendingTime?: PendingTime | null;
  pendingDrawing?: PendingDrawing | null;
  pendingSelection?: PendingSelection | null;
  jumpRequest?: { timeSec: number; nonce: number } | null;
  captureEnabled: boolean;
  format: "TEXT" | "HTML" | "VIDEO";
  durationSec?: number | null;
  emptyHint: ReactNode;
  sidebarHint?: ReactNode;
  sidebarFooter?: ReactNode;
  contentNotice?: ReactNode;
  cardActions?: (comment: TComment) => ReactNode;
  onPick?: (anchor: ViewerAnchor) => void;
  onPickTime?: (timeSec: number) => void;
  onPickRange?: (timeSec: number, endTimeSec: number) => void;
  onPickSelection?: (sel: PendingSelection) => void;
  onDrawingCommit?: (stroke: DrawingStroke) => void;
  onDrawingDisarm?: () => void;
  onSeekWithDraft?: (timeSec: number) => void;
};

export function isGeneralComment(c: ViewerComment): boolean {
  const noTime = c.anchor.timeSec === null || c.anchor.timeSec === undefined;
  return noTime && !c.anchor.path && !c.anchor.range;
}

export default function DeliverableViewer<TComment extends ViewerComment>({
  fileUrl,
  comments,
  pending,
  pendingTime,
  pendingDrawing,
  pendingSelection,
  jumpRequest,
  captureEnabled,
  format,
  durationSec,
  emptyHint,
  sidebarHint,
  sidebarFooter,
  contentNotice,
  cardActions,
  onPick,
  onPickTime,
  onPickRange,
  onPickSelection,
  onDrawingCommit,
  onDrawingDisarm,
  onSeekWithDraft,
}: Props<TComment>) {
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const commentsRef = useRef(comments);
  const captureRef = useRef(captureEnabled);
  const [rects, setRects] = useState<Record<string, Rect>>({});
  const [selRects, setSelRects] = useState<Record<string, { ok: boolean; rects: Rect[] }>>({});
  const [iframeHeight, setIframeHeight] = useState(2000);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoPaused, setVideoPaused] = useState(true);
  const [videoTime, setVideoTime] = useState(0);
  const [contentRect, setContentRect] = useState<Rect | null>(null);
  const [videoSize, setVideoSize] = useState<{ w: number; h: number } | null>(null);
  const [inProgress, setInProgress] = useState<DrawingStroke | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [tlDrag, setTlDrag] = useState<{ startSec: number; endSec: number } | null>(null);

  const draftRef = useRef(pendingDrawing);
  const pendingTimeRef = useRef(pendingTime);
  const pendingSelectionRef = useRef(pendingSelection);
  const inProgressRef = useRef(inProgress);
  const seekCbRef = useRef(onSeekWithDraft);
  const disarmCbRef = useRef(onDrawingDisarm);
  const selRectsRef = useRef(selRects);
  const formatRef = useRef(format);
  useEffect(() => {
    draftRef.current = pendingDrawing;
  }, [pendingDrawing]);
  useEffect(() => {
    pendingTimeRef.current = pendingTime;
  }, [pendingTime]);
  useEffect(() => {
    pendingSelectionRef.current = pendingSelection;
  }, [pendingSelection]);
  useEffect(() => {
    inProgressRef.current = inProgress;
  }, [inProgress]);
  useEffect(() => {
    seekCbRef.current = onSeekWithDraft;
  }, [onSeekWithDraft]);
  useEffect(() => {
    disarmCbRef.current = onDrawingDisarm;
  }, [onDrawingDisarm]);
  useEffect(() => {
    selRectsRef.current = selRects;
  }, [selRects]);
  useEffect(() => {
    formatRef.current = format;
  }, [format]);

  useEffect(() => {
    commentsRef.current = comments;
  }, [comments]);
  useEffect(() => {
    captureRef.current = captureEnabled;
  }, [captureEnabled]);
  useEffect(() => {
    setRects({});
    setSelRects({});
    setIframeHeight(2000);
    setVideoDuration(0);
    setVideoPaused(true);
    setVideoTime(0);
  }, [fileUrl]);

  function sendLocate() {
    const paths = [...new Set(commentsRef.current.map((c) => c.anchor.path))];
    iframeRef.current?.contentWindow?.postMessage(
      { source: "roughcut", type: "locate", paths },
      "*"
    );
  }

  // Ask the iframe to resolve every stored selection (plus the pending one) and
  // verify each against its stored quote. Only verified ranges get rects back.
  function sendLocateSelections() {
    if (formatRef.current === "VIDEO") return;
    const items: Record<string, unknown>[] = [];
    for (const c of commentsRef.current) {
      if (c.anchor.range) {
        items.push({ id: c.id, ...c.anchor.range, text: c.anchor.text });
      }
    }
    const ps = pendingSelectionRef.current;
    if (ps) items.push({ id: "pending", ...ps.range, text: ps.text });
    iframeRef.current?.contentWindow?.postMessage(
      { source: "roughcut", type: "locateSelections", items },
      "*"
    );
  }

  useEffect(() => {
    function onMsg(e: MessageEvent) {
      const d = e.data as {
        source?: string;
        type?: string;
        payload?: unknown;
        height?: unknown;
        rects?: unknown;
        items?: unknown;
      } | null;
      if (!d || d.source !== "roughcut") return;
      if (d.type === "pick") {
        if (!captureRef.current) return;
        const anchor = parseAnchor(d.payload);
        if (anchor) onPick?.(anchor);
      } else if (d.type === "pickSelection") {
        if (!captureRef.current) return;
        const sel = parseSelectionPayload(d.payload);
        if (sel) onPickSelection?.(sel);
      } else if (d.type === "height" && typeof d.height === "number" && Number.isFinite(d.height)) {
        setIframeHeight(Math.min(Math.max(Math.ceil(d.height), 400), 200000));
      } else if (d.type === "ready") {
        iframeRef.current?.contentWindow?.postMessage(
          { source: "roughcut", type: "mode", on: captureRef.current },
          "*"
        );
        sendLocate();
        sendLocateSelections();
      } else if (d.type === "rects" && Array.isArray(d.rects)) {
        const next: Record<string, Rect> = {};
        for (const entry of d.rects as { path: unknown; rect: Rect | null }[]) {
          if (typeof entry.path === "string" && entry.rect) next[entry.path] = entry.rect;
        }
        setRects(next);
      } else if (d.type === "selectionRects" && Array.isArray(d.items)) {
        const next = { ...selRectsRef.current };
        for (const it of d.items as { id?: unknown; ok?: unknown; rects?: unknown }[]) {
          if (typeof it.id !== "string" || !it.id) continue;
          next[it.id] = { ok: it.ok === true, rects: parseRectList(it.rects) };
        }
        setSelRects(next);
      }
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (format === "VIDEO") return;
    iframeRef.current?.contentWindow?.postMessage(
      { source: "roughcut", type: "mode", on: captureEnabled },
      "*"
    );
  }, [captureEnabled, format]);

  useEffect(() => {
    if (format === "VIDEO") return;
    sendLocate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comments, format]);

  useEffect(() => {
    if (format === "VIDEO") return;
    sendLocateSelections();
    if (!pendingSelection) {
      setSelRects((prev) => {
        if (!prev.pending) return prev;
        const next = { ...prev };
        delete next.pending;
        return next;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comments, pendingSelection, format]);

  // The iframe reflows when the window resizes; re-measure pins and highlights.
  useEffect(() => {
    if (format === "VIDEO") return;
    function onResize() {
      sendLocate();
      sendLocateSelections();
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format]);

  function updateContentRect() {
    const video = videoRef.current;
    const wrap = video?.parentElement;
    if (!video || !wrap) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) {
      setContentRect(null);
      setVideoSize(null);
      return;
    }
    const box = video.getBoundingClientRect();
    const wrapBox = wrap.getBoundingClientRect();
    const scale = Math.min(box.width / vw, box.height / vh);
    const w = vw * scale;
    const h = vh * scale;
    setContentRect({
      left: box.left - wrapBox.left + (box.width - w) / 2,
      top: box.top - wrapBox.top + (box.height - h) / 2,
      width: w,
      height: h,
    });
    setVideoSize({ w: vw, h: vh });
  }

  useEffect(() => {
    if (format !== "VIDEO") return;
    const video = videoRef.current;
    if (!video) return;
    const ro = new ResizeObserver(() => updateContentRect());
    ro.observe(video);
    window.addEventListener("resize", updateContentRect);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateContentRect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format]);

  useEffect(() => {
    if (format !== "VIDEO") return;
    function onFsChange() {
      const fs = document.fullscreenElement !== null;
      setFullscreen(fs);
      if (fs) {
        setInProgress(null);
        disarmCbRef.current?.();
      }
    }
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [format]);

  useEffect(() => {
    if (format !== "VIDEO") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    function handleSeeked() {
      const draft = draftRef.current;
      const pt = pendingTimeRef.current;
      if (!draft || draft.strokes.length === 0 || !pt) return;
      const t = videoRef.current?.currentTime ?? 0;
      if (Math.abs(t - pt.timeSec) <= SEEK_SLACK_SEC) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => seekCbRef.current?.(t), 300);
    }
    function handlePlay() {
      // Draft protections apply to the new-comment flow only (pendingTime set).
      // While editing a comment, the drawing stays anchored to its saved second,
      // like the saved-drawing overlay, so playback is not interrupted.
      if (!pendingTimeRef.current) return;
      const hasDraft = (draftRef.current?.strokes.length ?? 0) > 0 || inProgressRef.current !== null;
      if (hasDraft) videoRef.current?.pause();
    }
    const video = videoRef.current;
    if (!video) return;
    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("play", handlePlay);
    return () => {
      video.removeEventListener("seeked", handleSeeked);
      video.removeEventListener("play", handlePlay);
      if (timer) clearTimeout(timer);
    };
  }, [format]);

  useEffect(() => {
    if (pendingDrawing) setActiveCommentId(null);
  }, [pendingDrawing]);

  useEffect(() => {
    if (format !== "VIDEO" || !jumpRequest) return;
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = jumpRequest.timeSec;
    video.pause();
    setVideoTime(jumpRequest.timeSec);
  }, [jumpRequest, format]);

  function jumpTo(comment: TComment) {
    if (format === "VIDEO") {
      const video = videoRef.current;
      if (video && comment.anchor.timeSec !== null && comment.anchor.timeSec !== undefined) {
        video.currentTime = comment.anchor.timeSec;
        video.pause();
      }
      setActiveCommentId(comment.id);
      return;
    }
    if (comment.anchor.range) {
      const sr = selRects[comment.id];
      if (sr?.ok && sr.rects.length > 0 && viewerRef.current) {
        const first = sr.rects[0];
        const target = first.top + first.height / 2 - viewerRef.current.clientHeight / 2;
        viewerRef.current.scrollTo({ top: Math.max(target, 0), behavior: "smooth" });
      }
      return;
    }
    const rect = rects[comment.anchor.path];
    if (rect && viewerRef.current) {
      const target = rect.top + (comment.anchor.yPct / 100) * rect.height - viewerRef.current.clientHeight / 2;
      viewerRef.current.scrollTo({ top: Math.max(target, 0), behavior: "smooth" });
    }
    iframeRef.current?.contentWindow?.postMessage(
      { source: "roughcut", type: "jump", path: comment.anchor.path },
      "*"
    );
  }

  function pinPos(path: string, xPct: number, yPct: number) {
    const rect = rects[path];
    if (!rect) return null;
    return {
      left: rect.left + (xPct / 100) * rect.width,
      top: rect.top + (yPct / 100) * rect.height,
    };
  }

  function timelineSecFromEvent(e: React.PointerEvent<HTMLDivElement>): number | null {
    const el = timelineRef.current;
    if (!el || dur <= 0) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const pct = (e.clientX - rect.left) / rect.width;
    return Math.min(Math.max(pct, 0), 1) * dur;
  }

  function onTimelinePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!captureRef.current) return;
    if (e.target && (e.target as HTMLElement).closest?.(".tl-pin")) return;
    const t = timelineSecFromEvent(e);
    if (t === null) return;
    e.preventDefault();
    timelineRef.current?.setPointerCapture(e.pointerId);
    setTlDrag({ startSec: t, endSec: t });
  }

  function onTimelinePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    setTlDrag((d) => {
      if (!d) return d;
      const t = timelineSecFromEvent(e);
      return t === null ? d : { ...d, endSec: t };
    });
  }

  function onTimelinePointerUp() {
    const drag = tlDrag;
    if (!drag) return;
    setTlDrag(null);
    const a = Math.min(drag.startSec, drag.endSec);
    const b = Math.max(drag.startSec, drag.endSec);
    if (b - a >= TIMELINE_DRAG_MIN_SEC) onPickRange?.(a, b);
  }

  function quoteLabel(comment: TComment): string | null {
    if (comment.anchor.timeSec !== null && comment.anchor.timeSec !== undefined) {
      const end = comment.anchor.endTimeSec;
      return end !== null && end !== undefined
        ? `${fmtTime(comment.anchor.timeSec)}–${fmtTime(end)}`
        : fmtTime(comment.anchor.timeSec);
    }
    return null;
  }

  const dur = videoDuration || durationSec || 0;
  const timePct = (t: number) => `${Math.min(Math.max((t / dur) * 100, 0), 100)}%`;

  function timelinePin(comment: TComment) {
    if (comment.anchor.timeSec === null || comment.anchor.timeSec === undefined || dur <= 0) return null;
    const end = comment.anchor.endTimeSec;
    const isRange = end !== null && end !== undefined;
    const style: React.CSSProperties = isRange
      ? {
          left: timePct(comment.anchor.timeSec),
          width: `${((Math.min(end, dur) - comment.anchor.timeSec) / dur) * 100}%`,
        }
      : { left: timePct(comment.anchor.timeSec) };
    return (
      <button
        key={comment.id}
        type="button"
        className={
          isRange
            ? comment.resolved
              ? "tl-pin range resolved"
              : "tl-pin range"
            : comment.resolved
              ? "tl-pin resolved"
              : "tl-pin"
        }
        style={style}
        title={`${comment.authorName}: ${comment.body}`}
        aria-label={`Jump to comment by ${comment.authorName}`}
        onClick={() => jumpTo(comment)}
      />
    );
  }

  const sidebar = (
    <aside className="sidebar">
      <h2>Comments</h2>
      {sidebarHint}
      <div className="comment-list">
        {comments.length === 0 && emptyHint}
        {comments.map((c) => {
          const label = quoteLabel(c);
          const general = isGeneralComment(c);
          return (
            <div
              key={c.id}
              role="button"
              tabIndex={0}
              className={
                (c.resolved ? "comment-card resolved" : "comment-card") + (general ? " general" : "")
              }
              onClick={() => {
                if (!general) jumpTo(c);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  if (!general) jumpTo(c);
                }
              }}
            >
              <div className="meta">
                {c.authorName}
                {general && <span className="general-badge">General</span>}
                {c.drawing ? <span className="resolved-badge">drawing</span> : null}
                {c.resolved && <span className="resolved-badge">resolved</span>}
              </div>
              {label && <div className="quote time">{label}</div>}
              {!label && c.anchor.text && <div className="quote">&ldquo;{c.anchor.text}&rdquo;</div>}
              {c.anchor.range && selRects[c.id] && !selRects[c.id].ok && (
                <div className="quote missing">Couldn&rsquo;t find this passage on the page</div>
              )}
              <div className="body">{c.body}</div>
              {cardActions?.(c)}
            </div>
          );
        })}
      </div>
      {sidebarFooter}
    </aside>
  );

  if (format === "VIDEO") {
    const draftStrokes = pendingDrawing?.strokes ?? [];
    const savedActive = activeCommentId ? comments.find((c) => c.id === activeCommentId) ?? null : null;
    const savedDrawing = pendingDrawing ? null : parseStoredDrawing(savedActive?.drawing);
    const savedStrokes = savedDrawing?.strokes ?? [];
    const anchoredSec = pendingDrawing?.anchoredSec;
    const draftAway =
      typeof anchoredSec === "number" && Math.abs(videoTime - anchoredSec) > SEEK_SLACK_SEC;
    const showOverlay =
      !fullscreen &&
      contentRect !== null &&
      videoSize !== null &&
      (pendingDrawing
        ? !draftAway &&
          (Boolean(pendingDrawing.armed) || draftStrokes.length > 0 || inProgress !== null)
        : savedStrokes.length > 0);
    const svgStrokes: DrawingStroke[] = pendingDrawing
      ? inProgress
        ? [...draftStrokes, inProgress]
        : draftStrokes
      : savedStrokes;

    function svgPoint(e: React.PointerEvent<SVGSVGElement>): DrawingPoint | null {
      const svg = svgRef.current;
      if (!svg) return null;
      const box = svg.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return null;
      const x = ((e.clientX - box.left) / box.width) * 100;
      const y = ((e.clientY - box.top) / box.height) * 100;
      return {
        x: Math.min(Math.max(Math.round(x * 100) / 100, 0), 100),
        y: Math.min(Math.max(Math.round(y * 100) / 100, 0), 100),
      };
    }

    function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
      const pd = pendingDrawing;
      if (!pd?.armed || fullscreen) return;
      const p = svgPoint(e);
      if (!p) return;
      e.preventDefault();
      svgRef.current?.setPointerCapture(e.pointerId);
      setInProgress(
        pd.brush === "freehand"
          ? { brush: pd.brush, color: pd.color, points: [p] }
          : { brush: pd.brush, color: pd.color, points: [p, p] }
      );
    }

    function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
      if (!inProgress || fullscreen) return;
      const p = svgPoint(e);
      if (!p) return;
      if (inProgress.brush === "freehand") {
        const last = inProgress.points[inProgress.points.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) < MIN_POINT_DIST) return;
        setInProgress({ ...inProgress, points: [...inProgress.points, p] });
      } else {
        setInProgress({ ...inProgress, points: [inProgress.points[0], p] });
      }
    }

    function onPointerUp() {
      const cur = inProgress;
      if (!cur) return;
      setInProgress(null);
      if (cur.brush === "freehand") {
        if (cur.points.length < 2) return;
      } else {
        const [a, b] = cur.points;
        if (Math.hypot(b.x - a.x, b.y - a.y) < MIN_POINT_DIST) return;
      }
      onDrawingCommit?.(cur);
    }

    return (
      <div className="main">
        <div className="viewer">
          {contentNotice && <div className="warn-banner">{contentNotice}</div>}
          <div className="video-wrap">
            <video
              ref={videoRef}
              src={fileUrl}
              controls
              preload="metadata"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setVideoDuration(d);
                updateContentRect();
              }}
              onPlay={() => setVideoPaused(false)}
              onPause={(e) => {
                setVideoPaused(true);
                setVideoTime(e.currentTarget.currentTime);
              }}
              onSeeked={(e) => {
                if (videoRef.current?.paused) setVideoTime(e.currentTarget.currentTime);
              }}
              onTimeUpdate={(e) => {
                if (draftRef.current?.anchoredSec != null) setVideoTime(e.currentTarget.currentTime);
              }}
            />
            {showOverlay && contentRect && videoSize && (
              <svg
                ref={svgRef}
                className={pendingDrawing?.armed ? "draw-overlay armed" : "draw-overlay"}
                viewBox={`0 0 ${videoSize.w} ${videoSize.h}`}
                preserveAspectRatio="none"
                style={{
                  left: contentRect.left,
                  top: contentRect.top,
                  width: contentRect.width,
                  height: contentRect.height,
                  pointerEvents: pendingDrawing?.armed ? "auto" : "none",
                }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setInProgress(null)}
              >
                {svgStrokes.map((s, i) => (
                  <StrokeShape key={i} stroke={s} vw={videoSize.w} vh={videoSize.h} unit={videoSize.w / contentRect.width} />
                ))}
              </svg>
            )}
            {dur > 0 && (
              <div
                ref={timelineRef}
                className="timeline"
                aria-label="Comment timeline"
                onPointerDown={onTimelinePointerDown}
                onPointerMove={onTimelinePointerMove}
                onPointerUp={onTimelinePointerUp}
                onPointerCancel={() => setTlDrag(null)}
              >
                {tlDrag && (
                  <span
                    className="tl-drag"
                    style={{
                      left: timePct(Math.min(tlDrag.startSec, tlDrag.endSec)),
                      width: `${(Math.abs(tlDrag.endSec - tlDrag.startSec) / dur) * 100}%`,
                    }}
                  />
                )}
                {comments.map((c) => timelinePin(c))}
                {pendingTime && pendingTime.endTimeSec === null && (
                  <button
                    type="button"
                    className="tl-pin pending"
                    style={{ left: timePct(pendingTime.timeSec) }}
                    title="New comment"
                    aria-label="New comment location"
                  />
                )}
                {pendingTime && pendingTime.endTimeSec !== null && (
                  <button
                    type="button"
                    className="tl-pin range pending"
                    style={{
                      left: timePct(pendingTime.timeSec),
                      width: `${((pendingTime.endTimeSec - pendingTime.timeSec) / dur) * 100}%`,
                    }}
                    title="New comment"
                    aria-label="New comment location"
                  />
                )}
              </div>
            )}
            {captureEnabled && videoPaused && dur > 0 && !pendingTime && !draftAway && (
              <button
                type="button"
                className="primary tl-capture"
                onClick={() => onPickTime?.(videoRef.current?.currentTime ?? videoTime)}
              >
                Comment at {fmtTime(videoRef.current?.currentTime ?? videoTime)}
              </button>
            )}
            {draftAway && (draftStrokes.length > 0 || inProgress !== null) && (
              <button
                type="button"
                className="primary tl-capture"
                onClick={() => {
                  const video = videoRef.current;
                  if (video && typeof anchoredSec === "number") {
                    video.currentTime = anchoredSec;
                    video.pause();
                  }
                }}
              >
                Back to {fmtTime(anchoredSec ?? 0)}
              </button>
            )}
          </div>
        </div>
        {sidebar}
      </div>
    );
  }

  return (
    <div className="main">
      <div className="viewer" ref={viewerRef}>
        {contentNotice && <div className="warn-banner">{contentNotice}</div>}
        <div className="viewer-inner" style={{ height: iframeHeight }}>
          <iframe
            ref={iframeRef}
            src={fileUrl}
            title="Deliverable preview"
            sandbox="allow-scripts"
            style={{ height: iframeHeight }}
          />
          <div className="pins">
            {comments.map((c) => {
              const sr = c.anchor.range ? selRects[c.id] : null;
              if (sr?.ok && sr.rects.length > 0) {
                const first = sr.rects[0];
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={c.resolved ? "pin resolved" : "pin"}
                    style={{ left: first.left, top: first.top + first.height / 2 }}
                    title={`${c.authorName}: ${c.body}`}
                    aria-label={`Jump to comment by ${c.authorName}`}
                    onClick={() => jumpTo(c)}
                  />
                );
              }
              if (c.anchor.range) return null;
              const pos = pinPos(c.anchor.path, c.anchor.xPct, c.anchor.yPct);
              if (!pos) return null;
              return (
                <button
                  key={c.id}
                  type="button"
                  className={c.resolved ? "pin resolved" : "pin"}
                  style={pos}
                  title={`${c.authorName}: ${c.body}`}
                  aria-label={`Jump to comment by ${c.authorName}`}
                  onClick={() => jumpTo(c)}
                />
              );
            })}
            {pending && (
              <button
                type="button"
                className="pin pending"
                style={{
                  left: pending.rect.left + (pending.xPct / 100) * pending.rect.width,
                  top: pending.rect.top + (pending.yPct / 100) * pending.rect.height,
                }}
                title="New comment"
                aria-label="New comment location"
              />
            )}
            {pendingSelection && selRects.pending?.ok && selRects.pending.rects.length > 0 && (
              <button
                type="button"
                className="pin pending"
                style={{
                  left: selRects.pending.rects[0].left,
                  top: selRects.pending.rects[0].top + selRects.pending.rects[0].height / 2,
                }}
                title="New comment"
                aria-label="New comment location"
              />
            )}
          </div>
          <div className="sel-highlights" aria-hidden="true">
            {comments.map((c) => {
              const sr = c.anchor.range ? selRects[c.id] : null;
              if (!sr?.ok) return null;
              return sr.rects.map((r, i) => (
                <span
                  key={`${c.id}:${i}`}
                  className={c.resolved ? "sel-hl resolved" : "sel-hl"}
                  style={{ left: r.left, top: r.top, width: r.width, height: r.height }}
                />
              ));
            })}
            {pendingSelection &&
              selRects.pending?.ok &&
              selRects.pending.rects.map((r, i) => (
                <span
                  key={`pending:${i}`}
                  className="sel-hl pending"
                  style={{ left: r.left, top: r.top, width: r.width, height: r.height }}
                />
              ))}
          </div>
        </div>
      </div>
      {sidebar}
    </div>
  );
}

// The overlay script is ours, but the message channel is untrusted: guard the shape.
function parseSelectionPayload(raw: unknown): PendingSelection | null {
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const int = (v: unknown) =>
    typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1_000_000 ? v : null;
  const startPath = str(s.startPath).slice(0, 500);
  const endPath = str(s.endPath).slice(0, 500);
  const startOffset = int(s.startOffset);
  const endOffset = int(s.endOffset);
  const text = str(s.text).slice(0, 500);
  if (!startPath || !endPath || startOffset === null || endOffset === null || !text) return null;
  return { range: { startPath, startOffset, endPath, endOffset }, text };
}

function parseRectList(raw: unknown): Rect[] {
  if (!Array.isArray(raw)) return [];
  const out: Rect[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const left = num(r?.left);
    const top = num(r?.top);
    const width = num(r?.width);
    const height = num(r?.height);
    if (left === null || top === null || width === null || height === null) continue;
    out.push({ left, top, width, height });
  }
  return out;
}

function parseAnchor(raw: unknown): ViewerAnchor | null {  if (typeof raw !== "object" || raw === null) return null;
  const a = raw as Record<string, unknown>;
  const path = typeof a.path === "string" ? a.path.trim().slice(0, 500) : "";
  const text = typeof a.text === "string" ? a.text.slice(0, 200) : "";
  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const xPct = num(a.xPct);
  const yPct = num(a.yPct);
  if (!path || xPct === null || yPct === null || xPct < 0 || xPct > 100 || yPct < 0 || yPct > 100) {
    return null;
  }
  const rectRaw = typeof a.rect === "object" && a.rect !== null ? (a.rect as Record<string, unknown>) : {};
  const left = num(rectRaw.left);
  const top = num(rectRaw.top);
  const width = num(rectRaw.width);
  const height = num(rectRaw.height);
  if (left === null || top === null || width === null || height === null || width < 0 || height < 0) {
    return null;
  }
  return { path, text, xPct, yPct, rect: { left, top, width, height } };
}

// Stored drawings were validated server-side at write time; this only guards the shape.
export function parseStoredDrawing(raw: unknown): Drawing | null {
  if (!raw || typeof raw !== "object") return null;
  if (!Array.isArray((raw as { strokes?: unknown }).strokes)) return null;
  return raw as Drawing;
}

const STROKE_PX = 3;
const ARROW_HEAD_PX = 13;

function StrokeShape({
  stroke,
  vw,
  vh,
  unit,
}: {
  stroke: DrawingStroke;
  vw: number;
  vh: number;
  unit: number;
}) {
  const X = (p: DrawingPoint) => (p.x / 100) * vw;
  const Y = (p: DrawingPoint) => (p.y / 100) * vh;
  const sw = STROKE_PX * unit;
  if (stroke.brush === "rect") {
    const [a, b] = stroke.points;
    return (
      <rect
        x={Math.min(X(a), X(b))}
        y={Math.min(Y(a), Y(b))}
        width={Math.abs(X(b) - X(a))}
        height={Math.abs(Y(b) - Y(a))}
        fill="none"
        stroke={stroke.color}
        strokeWidth={sw}
        rx={2 * unit}
      />
    );
  }
  if (stroke.brush === "arrow") {
    const [a, b] = stroke.points;
    const x0 = X(a);
    const y0 = Y(a);
    const x1 = X(b);
    const y1 = Y(b);
    const head = ARROW_HEAD_PX * unit;
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const a1 = angle + Math.PI * 0.82;
    const a2 = angle - Math.PI * 0.82;
    const barbs = `${x1 + head * Math.cos(a1)},${y1 + head * Math.sin(a1)} ${x1 + head * Math.cos(a2)},${y1 + head * Math.sin(a2)}`;
    return (
      <g>
        <line x1={x0} y1={y0} x2={x1} y2={y1} stroke={stroke.color} strokeWidth={sw} strokeLinecap="round" />
        <polygon points={`${x1},${y1} ${barbs}`} fill={stroke.color} />
      </g>
    );
  }
  return (
    <polyline
      points={stroke.points.map((p) => `${X(p)},${Y(p)}`).join(" ")}
      fill="none"
      stroke={stroke.color}
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}
