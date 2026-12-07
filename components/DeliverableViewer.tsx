"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export type ViewerAnchor = {
  path: string;
  text: string;
  xPct: number;
  yPct: number;
  rect: { left: number; top: number; width: number; height: number };
};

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
  };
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

type Props<TComment extends ViewerComment> = {
  fileUrl: string;
  comments: TComment[];
  pending?: ViewerAnchor | null;
  pendingTime?: PendingTime | null;
  modeOn: boolean;
  format: "TEXT" | "HTML" | "VIDEO";
  durationSec?: number | null;
  emptyHint: ReactNode;
  cardActions?: (comment: TComment) => ReactNode;
  onPick?: (anchor: ViewerAnchor) => void;
  onPickTime?: (timeSec: number) => void;
};

export default function DeliverableViewer<TComment extends ViewerComment>({
  fileUrl,
  comments,
  pending,
  pendingTime,
  modeOn,
  format,
  durationSec,
  emptyHint,
  cardActions,
  onPick,
  onPickTime,
}: Props<TComment>) {
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const commentsRef = useRef(comments);
  const modeRef = useRef(modeOn);
  const [rects, setRects] = useState<Record<string, Rect>>({});
  const [iframeHeight, setIframeHeight] = useState(2000);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoPaused, setVideoPaused] = useState(true);
  const [videoTime, setVideoTime] = useState(0);

  useEffect(() => {
    commentsRef.current = comments;
  }, [comments]);
  useEffect(() => {
    modeRef.current = modeOn;
  }, [modeOn]);
  useEffect(() => {
    setRects({});
    setIframeHeight(2000);
    setVideoDuration(0);
    setVideoPaused(true);
    setVideoTime(0);
  }, [fileUrl]);

  useEffect(() => {
    function locate() {
      const paths = [...new Set(commentsRef.current.map((c) => c.anchor.path))];
      iframeRef.current?.contentWindow?.postMessage(
        { source: "roughcut", type: "locate", paths },
        "*"
      );
    }
    function onMsg(e: MessageEvent) {
      const d = e.data as {
        source?: string;
        type?: string;
        payload?: unknown;
        height?: unknown;
        rects?: unknown;
      } | null;
      if (!d || d.source !== "roughcut") return;
      if (d.type === "pick") {
        if (!modeRef.current) return;
        const anchor = parseAnchor(d.payload);
        if (anchor) onPick?.(anchor);
      } else if (d.type === "height" && typeof d.height === "number" && Number.isFinite(d.height)) {
        setIframeHeight(Math.min(Math.max(Math.ceil(d.height), 400), 200000));
      } else if (d.type === "ready") {
        iframeRef.current?.contentWindow?.postMessage(
          { source: "roughcut", type: "mode", on: modeRef.current },
          "*"
        );
        locate();
      } else if (d.type === "rects" && Array.isArray(d.rects)) {
        const next: Record<string, Rect> = {};
        for (const entry of d.rects as { path: unknown; rect: Rect | null }[]) {
          if (typeof entry.path === "string" && entry.rect) next[entry.path] = entry.rect;
        }
        setRects(next);
      }
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (format === "VIDEO") return;
    iframeRef.current?.contentWindow?.postMessage(
      { source: "roughcut", type: "mode", on: modeOn },
      "*"
    );
  }, [modeOn, format]);

  useEffect(() => {
    if (format === "VIDEO") return;
    const paths = [...new Set(comments.map((c) => c.anchor.path))];
    iframeRef.current?.contentWindow?.postMessage(
      { source: "roughcut", type: "locate", paths },
      "*"
    );
  }, [comments, format]);

  function jumpTo(comment: TComment) {
    if (format === "VIDEO") {
      const video = videoRef.current;
      if (video && comment.anchor.timeSec !== null && comment.anchor.timeSec !== undefined) {
        video.currentTime = comment.anchor.timeSec;
        video.pause();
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
      <div className="comment-list">
        {comments.length === 0 && emptyHint}
        {comments.map((c) => {
          const label = quoteLabel(c);
          return (
            <div
              key={c.id}
              role="button"
              tabIndex={0}
              className={c.resolved ? "comment-card resolved" : "comment-card"}
              onClick={() => jumpTo(c)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  jumpTo(c);
                }
              }}
            >
              <div className="meta">
                {c.authorName}
                {c.resolved && <span className="resolved-badge">resolved</span>}
              </div>
              {label && <div className="quote time">{label}</div>}
              {!label && c.anchor.text && <div className="quote">&ldquo;{c.anchor.text}&rdquo;</div>}
              <div className="body">{c.body}</div>
              {cardActions?.(c)}
            </div>
          );
        })}
      </div>
    </aside>
  );

  if (format === "VIDEO") {
    return (
      <div className="main">
        <div className="viewer">
          <div className="video-wrap">
            <video
              ref={videoRef}
              src={fileUrl}
              controls
              preload="metadata"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setVideoDuration(d);
              }}
              onPlay={() => setVideoPaused(false)}
              onPause={(e) => {
                setVideoPaused(true);
                setVideoTime(e.currentTarget.currentTime);
              }}
              onSeeked={(e) => {
                if (videoRef.current?.paused) setVideoTime(e.currentTarget.currentTime);
              }}
            />
            {dur > 0 && (
              <div className="timeline" aria-label="Comment timeline">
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
            {modeOn && videoPaused && dur > 0 && !pendingTime && (
              <button
                type="button"
                className="primary tl-capture"
                onClick={() => onPickTime?.(videoRef.current?.currentTime ?? videoTime)}
              >
                Comment at {fmtTime(videoRef.current?.currentTime ?? videoTime)}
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
          </div>
        </div>
      </div>
      {sidebar}
    </div>
  );
}

function parseAnchor(raw: unknown): ViewerAnchor | null {
  if (typeof raw !== "object" || raw === null) return null;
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
