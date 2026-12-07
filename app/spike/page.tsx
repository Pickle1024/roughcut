"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Anchor, SpikeComment } from "@/lib/spike-store";

type RectsMessage = { path: unknown; rect: Anchor["rect"] | null };

function parseAnchor(raw: unknown): Anchor | null {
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

export default function Home() {
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const commentsRef = useRef<SpikeComment[]>([]);
  const modeRef = useRef(false);
  const [comments, setComments] = useState<SpikeComment[]>([]);
  const [pending, setPending] = useState<Anchor | null>(null);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [iframeHeight, setIframeHeight] = useState(2000);
  const [commentMode, setCommentMode] = useState(false);

  useEffect(() => {
    commentsRef.current = comments;
    modeRef.current = commentMode;
  }, [comments, commentMode]);

  useEffect(() => {
    const saved = localStorage.getItem("roughcut:name");
    if (saved) setName(saved);
    fetch("/api/spike/comments")
      .then((r) => (r.ok ? r.json() : []))
      .then((cs: SpikeComment[]) => setComments(cs))
      .catch(() => {});
  }, []);

  useEffect(() => {
    function locate() {
      const paths = commentsRef.current.map((c) => c.anchor.path);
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
        if (anchor) {
          setPending(anchor);
          setBody("");
          setError("");
        }
      } else if (d.type === "height" && typeof d.height === "number" && Number.isFinite(d.height)) {
        setIframeHeight(Math.min(Math.max(Math.ceil(d.height), 400), 200000));
      } else if (d.type === "ready") {
        iframeRef.current?.contentWindow?.postMessage(
          { source: "roughcut", type: "mode", on: modeRef.current },
          "*"
        );
        locate();
      } else if (d.type === "rects" && Array.isArray(d.rects)) {
        const rects = d.rects as RectsMessage[];
        setComments((cs) =>
          cs.map((c) => {
            const m = rects.find((r) => r.path === c.anchor.path);
            return m && m.rect ? { ...c, anchor: { ...c.anchor, rect: m.rect } } : c;
          })
        );
      }
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  function toggleMode() {
    const on = !commentMode;
    setCommentMode(on);
    if (!on) setPending(null);
    iframeRef.current?.contentWindow?.postMessage(
      { source: "roughcut", type: "mode", on },
      "*"
    );
  }

  function jumpTo(comment: SpikeComment) {
    const a = comment.anchor;
    const viewer = viewerRef.current;
    if (viewer) {
      const target = a.rect.top + (a.yPct / 100) * a.rect.height - viewer.clientHeight / 2;
      viewer.scrollTo({ top: Math.max(target, 0), behavior: "smooth" });
    }
    iframeRef.current?.contentWindow?.postMessage(
      { source: "roughcut", type: "jump", path: a.path },
      "*"
    );
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pending) return;
    if (!name.trim() || !body.trim()) {
      setError("Name and comment are both required.");
      return;
    }
    try {
      const res = await fetch("/api/spike/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          authorName: name.trim(),
          body: body.trim(),
          anchor: pending,
        }),
      });
      if (!res.ok) {
        setError("Could not save the comment. Try again.");
        return;
      }
      const created = (await res.json()) as SpikeComment;
      setComments((cs) => [...cs, created]);
      localStorage.setItem("roughcut:name", name.trim());
      setPending(null);
      setBody("");
      setError("");
    } catch {
      setError("Could not save the comment. Try again.");
    }
  }

  function pinPos(a: Anchor) {
    return {
      left: a.rect.left + (a.xPct / 100) * a.rect.width,
      top: a.rect.top + (a.yPct / 100) * a.rect.height,
    };
  }

  return (
    <div className="page">
      <header className="topbar">
        <a href="/" className="spike-home">← Workspace</a>
        <strong>Roughcut</strong>
        <span className="badge">Step 1 spike — sandbox annotation</span>
        <span className="badge">
          {comments.length} comment{comments.length === 1 ? "" : "s"}
        </span>
        <label className="mode">
          <span>Comment mode</span>
          <button
            type="button"
            role="switch"
            aria-checked={commentMode}
            className="switch"
            onClick={toggleMode}
          >
            <span className="knob" />
          </button>
        </label>
      </header>
      <div className="main">
        <div className="viewer" ref={viewerRef}>
          <div className="viewer-inner" style={{ height: iframeHeight }}>
            <iframe
              ref={iframeRef}
              src="/api/file"
              title="Storyboard preview"
              sandbox="allow-scripts"
              style={{ height: iframeHeight }}
            />
            <div className="pins">
              {comments.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="pin"
                  style={pinPos(c.anchor)}
                  title={`${c.authorName}: ${c.body}`}
                  aria-label={`Jump to comment by ${c.authorName}`}
                  onClick={() => jumpTo(c)}
                />
              ))}
              {pending && (
                <button
                  type="button"
                  className="pin pending"
                  style={pinPos(pending)}
                  title="New comment"
                  aria-label="New comment location"
                />
              )}
            </div>
          </div>
        </div>
        <aside className="sidebar">
          <h2>Comments</h2>
          <div className="comment-list">
            {comments.length === 0 && (
              <p className="empty">
                Click any title, sentence or image in the preview to leave the first comment.
              </p>
            )}
            {comments.map((c) => (
              <button key={c.id} type="button" className="comment-card" onClick={() => jumpTo(c)}>
                <div className="meta">{c.authorName}</div>
                {c.anchor.text && <div className="quote">&ldquo;{c.anchor.text}&rdquo;</div>}
                <div className="body">{c.body}</div>
              </button>
            ))}
          </div>
        </aside>
      </div>
      {pending && (
        <form className="comment-box" onSubmit={submit}>
          <p className="on">Comment on: &ldquo;{pending.text || "this element"}&rdquo;</p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            maxLength={60}
          />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write your feedback…"
            maxLength={2000}
            autoFocus
          />
          {error && <p className="err">{error}</p>}
          <div className="row">
            <button type="button" className="ghost" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button type="submit" className="primary">
              Post
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
