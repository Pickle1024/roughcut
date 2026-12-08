"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import DeliverableViewer, {
  fmtTime,
  parseStoredDrawing,
  parseTimeInput,
  type PendingDrawing,
  type PendingSelection,
  type PendingTime,
  type ViewerAnchor,
  type ViewerComment,
} from "@/components/DeliverableViewer";
import StageBar from "@/components/StageBar";
import { fmtDateTime } from "@/lib/format";
import {
  commitDrawingStroke,
  DRAWING_COLORS,
  MAX_DRAWING_STROKES,
  type DrawingBrush,
  type DrawingStroke,
} from "@/lib/comments";

type ShareDeliverable = {
  id: string;
  name: string;
  format: "TEXT" | "HTML" | "VIDEO";
  position: number;
  versions: { id: string; number: number; note: string | null; approvedAt: string | null; approvedByName: string | null; durationSec: number | null; unresolved: number; createdAt: string }[];
  latestVersionId: string | null;
  unresolved: number;
};

type SharePayload = {
  project: { name: string };
  deliverables: ShareDeliverable[];
};

type ClientComment = ViewerComment & { own: boolean };

type EditState = {
  id: string;
  body: string;
  video: boolean;
  strokes: DrawingStroke[];
  anchoredSec?: number;
};

type JumpRequest = { timeSec: number; nonce: number };

function loadOrCreateClientToken(): string {
  const KEY = "roughcut:token";
  let token = localStorage.getItem(KEY);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    token = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    localStorage.setItem(KEY, token);
  }
  return token;
}

export default function ClientShareView({ token }: { token: string }) {
  const [clientToken, setClientToken] = useState<string | null>(null);
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<Record<string, string | undefined>>({});
  const [comments, setComments] = useState<ClientComment[]>([]);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [generalBody, setGeneralBody] = useState("");
  const [hintDismissed, setHintDismissed] = useState(true);
  const [pending, setPending] = useState<ViewerAnchor | null>(null);
  const [pendingTime, setPendingTime] = useState<PendingTime | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);
  const [endTimeDraft, setEndTimeDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<EditState | null>(null);
  const [jumpRequest, setJumpRequest] = useState<JumpRequest | null>(null);
  const jumpNonceRef = useRef(0);
  const [draftDrawing, setDraftDrawing] = useState<DrawingStroke[]>([]);
  const [drawBrush, setDrawBrush] = useState<DrawingBrush>("freehand");
  const [drawColor, setDrawColor] = useState<string>(DRAWING_COLORS[0]);
  const [drawArmed, setDrawArmed] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [approveName, setApproveName] = useState("");
  const [approveBusy, setApproveBusy] = useState(false);
  const [approveError, setApproveError] = useState("");

  const loadComments = useCallback(
    async (t: string, vid: string) => {
      const res = await fetch(`/api/share/${token}/versions/${vid}/comments`, {
        headers: { "x-roughcut-token": t },
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as { comments: ClientComment[] };
        setComments(data.comments);
      }
    },
    [token]
  );

  const loadPayload = useCallback(async () => {
    const res = await fetch(`/api/share/${token}`, { cache: "no-store" });
    if (res.status === 404) {
      setNotFound(true);
      return;
    }
    if (!res.ok) throw new Error("failed");
    setPayload((await res.json()) as SharePayload);
  }, [token]);

  useEffect(() => {
    const t = loadOrCreateClientToken();
    setClientToken(t);
    const savedName = localStorage.getItem("roughcut:name");
    if (savedName) setName(savedName);
    setHintDismissed(localStorage.getItem("roughcut:hint-dismissed") === "1");
    loadPayload().catch(() => setError("Could not load this project. Try refreshing."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, loadPayload]);

  const deliverables = payload?.deliverables ?? [];
  const active = deliverables.find((d) => d.id === activeId) ?? deliverables[0] ?? null;
  useEffect(() => {
    if (deliverables.length > 0 && !deliverables.some((d) => d.id === activeId)) {
      setActiveId(deliverables[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliverables.map((d) => d.id).join(",")]);

  const versionsDesc = [...(active?.versions ?? [])].sort((a, b) => b.number - a.number);
  const latest = versionsDesc[0];
  const selected = versionsDesc.find((v) => v.id === selectedVersion[active?.id ?? ""]) ?? latest;
  const versionId = selected?.id ?? null;
  const isOld = Boolean(selected && latest && selected.number < latest.number);
  // Shown while the client is on the latest version: every older version that
  // still has unresolved comments, so "did I look at v1's notes?" is visible.
  const olderUnresolved =
    !isOld && latest
      ? versionsDesc.filter((v) => v.number < latest.number && v.unresolved > 0)
      : [];

  useEffect(() => {
    if (clientToken && versionId) {
      setComments([]);
      void loadComments(clientToken, versionId);
    }
  }, [clientToken, versionId, loadComments]);

  useEffect(() => {
    setPending(null);
    setPendingTime(null);
    setPendingSelection(null);
    setEndTimeDraft("");
    setEditing(null);
    setJumpRequest(null);
    setError("");
    setDraftDrawing([]);
    setDrawArmed(false);
  }, [versionId, isOld]);

  const pendingDrawing: PendingDrawing | null = useMemo(() => {
    if (editing) {
      return editing.video
        ? {
            strokes: editing.strokes,
            brush: drawBrush,
            color: drawColor,
            armed: drawArmed,
            anchoredSec: editing.anchoredSec,
          }
        : null;
    }
    return pendingTime
      ? { strokes: draftDrawing, brush: drawBrush, color: drawColor, armed: drawArmed }
      : null;
  }, [editing, pendingTime, draftDrawing, drawBrush, drawColor, drawArmed]);

  function onDrawingCommit(stroke: DrawingStroke) {
    if (editing?.video) {
      setEditing((cur) => (cur ? { ...cur, strokes: commitDrawingStroke(cur.strokes, stroke) } : cur));
      return;
    }
    setDraftDrawing((prev) => commitDrawingStroke(prev, stroke));
  }

  function onSeekWithDraft(newTime: number) {
    const ok = window.confirm(
      "The video moved to a different moment. Discard the drawing and comment at the new moment instead?"
    );
    if (ok) {
      setDraftDrawing([]);
      setDrawArmed(false);
      setEndTimeDraft("");
      setPendingTime({ timeSec: newTime, endTimeSec: null });
    }
  }

  function onPickRange(timeSec: number, endTimeSec: number) {
    setEditing(null);
    setDrawArmed(false);
    setPendingTime({ timeSec, endTimeSec });
    setEndTimeDraft(fmtTime(endTimeSec));
    setBody("");
    setError("");
  }

  function onPick(anchor: ViewerAnchor) {
    setEditing(null);
    setDrawArmed(false);
    setPendingTime(null);
    setPendingSelection(null);
    setPending(anchor);
    setBody("");
    setError("");
  }

  function onPickSelection(sel: PendingSelection) {
    setEditing(null);
    setDrawArmed(false);
    setPending(null);
    setPendingTime(null);
    setEndTimeDraft("");
    setPendingSelection(sel);
    setBody("");
    setError("");
  }

  function onPickTime(timeSec: number) {
    setEditing(null);
    setDrawArmed(false);
    setPending(null);
    setPendingSelection(null);
    setPendingTime({ timeSec, endTimeSec: null });
    setEndTimeDraft("");
    setBody("");
    setError("");
  }

  function startEdit(c: ClientComment) {
    const video = active?.format === "VIDEO";
    setPending(null);
    setPendingTime(null);
    setPendingSelection(null);
    setEndTimeDraft("");
    setDraftDrawing([]);
    setError("");
    setEditing({
      id: c.id,
      body: c.body,
      video,
      strokes: parseStoredDrawing(c.drawing)?.strokes ?? [],
      anchoredSec: video && c.anchor.timeSec !== null && c.anchor.timeSec !== undefined ? c.anchor.timeSec : undefined,
    });
    if (video && c.anchor.timeSec !== null && c.anchor.timeSec !== undefined) {
      jumpNonceRef.current += 1;
      setJumpRequest({ timeSec: c.anchor.timeSec, nonce: jumpNonceRef.current });
    }
  }

  function setEditStrokes(next: DrawingStroke[]) {
    setEditing((cur) => (cur ? { ...cur, strokes: next } : cur));
  }

  function cancelEdit() {
    setEditing(null);
    setDrawArmed(false);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pending || !versionId || !clientToken) return;
    if (!name.trim() || !body.trim()) {
      setError("Name and comment are both required.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/share/${token}/versions/${versionId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-roughcut-token": clientToken },
        body: JSON.stringify({
          authorName: name.trim(),
          body: body.trim(),
          anchor: pending,
        }),
      });
      if (res.status === 201) {
        localStorage.setItem("roughcut:name", name.trim());
        setPending(null);
        setBody("");
        await loadComments(clientToken, versionId);
      } else if (res.status === 409) {
        setError("This version is locked for new comments.");
      } else {
        setError("Could not save the comment. Try again.");
      }
    } catch {
      setError("Could not save the comment. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitSelection(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pendingSelection || !versionId || !clientToken) return;
    if (!name.trim() || !body.trim()) {
      setError("Name and comment are both required.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/share/${token}/versions/${versionId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-roughcut-token": clientToken },
        body: JSON.stringify({
          authorName: name.trim(),
          body: body.trim(),
          anchor: { selection: { ...pendingSelection.range, text: pendingSelection.text } },
        }),
      });
      if (res.status === 201) {
        localStorage.setItem("roughcut:name", name.trim());
        setPendingSelection(null);
        setBody("");
        await loadComments(clientToken, versionId);
      } else if (res.status === 409) {
        setError("This version is locked for new comments.");
      } else {
        setError("Could not save the comment. Try again.");
      }
    } catch {
      setError("Could not save the comment. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitTime(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pendingTime || !versionId || !clientToken) return;
    if (!name.trim() || !body.trim()) {
      setError("Name and comment are both required.");
      return;
    }
    let endTimeSec: number | null = null;
    if (endTimeDraft.trim()) {
      const parsed = parseTimeInput(endTimeDraft);
      if (parsed === null) {
        setError("Use a time like 0:12 or 1:02.");
        return;
      }
      if (parsed <= pendingTime.timeSec) {
        setError("The end must come after the start.");
        return;
      }
      endTimeSec = parsed;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/share/${token}/versions/${versionId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-roughcut-token": clientToken },
        body: JSON.stringify({
          authorName: name.trim(),
          body: body.trim(),
          anchor: { timeSec: pendingTime.timeSec, endTimeSec },
          drawing: draftDrawing.length > 0 ? { strokes: draftDrawing } : undefined,
        }),
      });
      if (res.status === 201) {
        localStorage.setItem("roughcut:name", name.trim());
        setPendingTime(null);
        setEndTimeDraft("");
        setBody("");
        setDraftDrawing([]);
        setDrawArmed(false);
        await loadComments(clientToken, versionId);
      } else if (res.status === 409) {
        setError("This version is locked for new comments.");
      } else {
        setError("Could not save the comment. Try again.");
      }
    } catch {
      setError("Could not save the comment. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitGeneral(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!versionId || !clientToken) return;
    if (!name.trim() || !generalBody.trim()) {
      setError("Name and comment are both required.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/share/${token}/versions/${versionId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-roughcut-token": clientToken },
        body: JSON.stringify({
          authorName: name.trim(),
          body: generalBody.trim(),
        }),
      });
      if (res.status === 201) {
        localStorage.setItem("roughcut:name", name.trim());
        setGeneralBody("");
        await loadComments(clientToken, versionId);
      } else if (res.status === 409) {
        setError("This version is locked for new comments.");
      } else {
        setError("Could not save the comment. Try again.");
      }
    } catch {
      setError("Could not save the comment. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(commentId: string, next: string) {
    if (!clientToken || !versionId) return;
    const cur = editing;
    if (!cur || cur.id !== commentId) return;
    setBusy(true);
    setError("");
    try {
      const payload: Record<string, unknown> = { body: next };
      if (cur.video) {
        payload.drawing = cur.strokes.length > 0 ? { strokes: cur.strokes } : null;
      }
      const res = await fetch(`/api/share/${token}/comments/${commentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-roughcut-token": clientToken },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setEditing(null);
        setDrawArmed(false);
        await loadComments(clientToken, versionId);
      } else if (res.status === 409) {
        setError("This comment can no longer be changed.");
      } else {
        setError("Could not save the change.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function deleteComment(commentId: string) {
    if (!clientToken || !versionId) return;
    if (!window.confirm("Delete this comment?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/share/${token}/comments/${commentId}`, {
        method: "DELETE",
        headers: { "x-roughcut-token": clientToken },
      });
      if (res.ok || res.status === 404) {
        await loadComments(clientToken, versionId);
      } else if (res.status === 409) {
        setError("This comment can no longer be deleted.");
      } else {
        setError("Could not delete the comment.");
      }
    } finally {
      setBusy(false);
    }
  }

  function openApprove() {
    setApproveName(name);
    setApproveError("");
    setApproveOpen(true);
  }

  async function submitApprove() {
    if (!versionId || !clientToken || !approveName.trim()) return;
    setApproveBusy(true);
    setApproveError("");
    try {
      const res = await fetch(`/api/share/${token}/versions/${versionId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-roughcut-token": clientToken },
        body: JSON.stringify({ authorName: approveName.trim() }),
      });
      if (res.ok) {
        localStorage.setItem("roughcut:name", approveName.trim());
        setName(approveName.trim());
        setApproveOpen(false);
        await loadPayload();
      } else if (res.status === 409) {
        setApproveError("This version can no longer be approved — a newer version exists.");
      } else {
        setApproveError("Could not approve. Try again.");
      }
    } catch {
      setApproveError("Could not approve. Try again.");
    } finally {
      setApproveBusy(false);
    }
  }

  if (notFound) {
    return (
      <div className="page">
        <header className="topbar">
          <strong>Roughcut</strong>
        </header>
        <p className="center-note">This link is not valid anymore. Ask for a new one.</p>
      </div>
    );
  }

  if (!payload) {
    return <div className="center-note">{error || "Loading…"}</div>;
  }

  const unresolved = deliverables.reduce((n, d) => n + d.unresolved, 0);

  if (deliverables.length === 0) {
    return (
      <div className="page">
        <header className="topbar">
          <strong>{payload.project.name}</strong>
        </header>
        <p className="center-note">Nothing has been shared yet. Check back later.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="topbar">
        <strong>{payload.project.name}</strong>
        <span className="tabs">
          {deliverables.map((d) => (
            <button
              key={d.id}
              type="button"
              className={d.id === active?.id ? "tab active" : "tab"}
              onClick={() => setActiveId(d.id)}
            >
              {d.name}
            </button>
          ))}
        </span>
        {unresolved > 0 && <span className="badge topbar-action">{unresolved} open</span>}
      </header>
      {deliverables.length > 0 && (
        <StageBar
          items={deliverables.map((d) => {
            const vs = [...d.versions].sort((a, b) => b.number - a.number);
            const l = vs[0];
            return l
              ? { name: d.name, state: l.approvedAt ? ("approved" as const) : ("awaiting" as const) }
              : { name: d.name, state: "empty" as const };
          })}
        />
      )}
      {active && selected ? (
        <div className="panel">
          <div className="panel-bar">
            <select
              className="version-select"
              value={selected.id}
              onChange={(e) => setSelectedVersion((prev) => ({ ...prev, [active.id]: e.target.value }))}
              aria-label={`${active.name} version`}
            >
              {versionsDesc.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.number}
                  {v.id === latest?.id ? " · latest" : ""}
                  {v.approvedAt ? " · approved" : ""}
                </option>
              ))}
            </select>
            {!isOld && !selected.approvedAt && (
              <button type="button" className="primary panel-bar-action" onClick={openApprove}>
                Approve this version
              </button>
            )}
          </div>

          {approveOpen && !isOld && !selected.approvedAt && (
            <form
              className="approve-box"
              onSubmit={(e) => {
                e.preventDefault();
                void submitApprove();
              }}
            >
              <p className="on">
                {selected.unresolved > 0
                  ? `This version still has ${selected.unresolved} unresolved comment${selected.unresolved === 1 ? "" : "s"}. `
                  : ""}
                Approve this version? It will be locked for new comments.
              </p>
              <input
                value={approveName}
                onChange={(e) => setApproveName(e.target.value)}
                placeholder="Your name"
                maxLength={60}
              />
              {approveError && <p className="err">{approveError}</p>}
              <div className="row">
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    setApproveOpen(false);
                    setApproveError("");
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="primary" disabled={approveBusy || !approveName.trim()}>
                  Confirm
                </button>
              </div>
            </form>
          )}

          {(selected.approvedAt || isOld || olderUnresolved.length > 0) && (
            <div className="version-banners">
              {!isOld &&
                olderUnresolved.map((v) => (
                  <div key={v.id} className="old-version-notice">
                    <span>
                      v{v.number} still has {v.unresolved} unresolved comment
                      {v.unresolved === 1 ? "" : "s"}.
                    </span>
                    <button
                      type="button"
                      className="ghost btn-sm"
                      onClick={() => setSelectedVersion((prev) => ({ ...prev, [active.id]: v.id }))}
                    >
                      Review
                    </button>
                  </div>
                ))}
              {selected.approvedAt && (
                <div className="approved-banner">
                  <span className="approved-line">
                    Approved by {selected.approvedByName ?? "the client"} · {fmtDateTime(selected.approvedAt)}
                  </span>
                  <span className="approved-sub">Comments are closed on this version.</span>
                </div>
              )}
              {isOld && (
                <div className="warn-banner">
                  This is an older version (v{selected.number}). Comments are closed.
                </div>
              )}
            </div>
          )}

          {selected.note && <div className="note-line">{selected.note}</div>}
          <DeliverableViewer
            key={selected.id}
            fileUrl={`/api/share/${token}/versions/${selected.id}/file`}
            comments={comments}
            pending={pending}
            pendingTime={pendingTime}
            pendingDrawing={pendingDrawing}
            pendingSelection={pendingSelection}
            jumpRequest={jumpRequest}
            captureEnabled={!isOld && !selected.approvedAt}
            format={active.format}
            durationSec={selected.durationSec}
            onPick={onPick}
            onPickTime={onPickTime}
            onPickRange={onPickRange}
            onPickSelection={onPickSelection}
            onDrawingCommit={onDrawingCommit}
            onDrawingDisarm={() => setDrawArmed(false)}
            onSeekWithDraft={onSeekWithDraft}
            sidebarHint={
              hintDismissed ? null : (
                <div className="sidebar-hint">
                  <span>
                    {active.format === "VIDEO"
                      ? "Pause the video to comment on a specific spot, or just write below."
                      : "Select text to comment on a specific spot, or just write below."}
                  </span>
                  <button
                    type="button"
                    className="sidebar-hint-dismiss"
                    aria-label="Dismiss"
                    onClick={() => {
                      setHintDismissed(true);
                      localStorage.setItem("roughcut:hint-dismissed", "1");
                    }}
                  >
                    ×
                  </button>
                </div>
              )
            }
            sidebarFooter={
              isOld || selected.approvedAt ? (
                <div className="sidebar-footer">
                  <p className="empty">Comments are closed on this version.</p>
                </div>
              ) : (
                <form
                  className="sidebar-footer"
                  onSubmit={(e) => void submitGeneral(e)}
                >
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    maxLength={60}
                  />
                  <textarea
                    value={generalBody}
                    onChange={(e) => setGeneralBody(e.target.value)}
                    placeholder="Write a comment about this version…"
                    maxLength={2000}
                    rows={2}
                  />
                  {error && <p className="err">{error}</p>}
                  <div className="row">
                    <button type="submit" className="primary btn-sm" disabled={busy || !generalBody.trim() || !name.trim()}>
                      Post
                    </button>
                  </div>
                </form>
              )
            }
            emptyHint={
              active.format === "VIDEO" ? (
                <p className="empty">
                  No comments yet. Pause the video to point at a moment, or write a comment below.
                </p>
              ) : (
                <p className="empty">
                  No comments yet. Select text to comment on a specific spot, or write a comment below.
                </p>
              )
            }
            cardActions={(c) =>
              editing?.id === c.id ? (
                <div className="card-actions" onClick={(e) => e.stopPropagation()}>
                  <textarea
                    value={editing.body}
                    onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                    maxLength={2000}
                    autoFocus
                  />
                  {editing.video && (
                    <div className="draw-toolbar">
                      <button
                        type="button"
                        className={drawArmed ? "primary btn-sm" : "ghost btn-sm"}
                        onClick={() => setDrawArmed((a) => !a)}
                        title="While drawing, the player controls are covered. Stop drawing to use them."
                      >
                        {drawArmed ? "Stop drawing" : "Draw on frame"}
                      </button>
                      {drawArmed && (
                        <span className="draw-tools">
                          {(["rect", "arrow", "freehand"] as DrawingBrush[]).map((b) => (
                            <button
                              key={b}
                              type="button"
                              className={drawBrush === b ? "ghost btn-sm active" : "ghost btn-sm"}
                              onClick={() => setDrawBrush(b)}
                              title={b === "rect" ? "Drag to draw a frame" : b === "arrow" ? "Drag to draw an arrow" : "Draw freely"}
                            >
                              {b === "rect" ? "Frame" : b === "arrow" ? "Arrow" : "Free"}
                            </button>
                          ))}
                          {DRAWING_COLORS.map((col) => (
                            <button
                              key={col}
                              type="button"
                              className={drawColor === col ? "swatch active" : "swatch"}
                              style={{ background: col }}
                              onClick={() => setDrawColor(col)}
                              aria-label={`Draw in ${col}`}
                            />
                          ))}
                        </span>
                      )}
                      <span className="draw-count">
                        {editing.strokes.length}/{MAX_DRAWING_STROKES}
                      </span>
                      <button
                        type="button"
                        className="ghost btn-sm"
                        disabled={editing.strokes.length === 0}
                        onClick={() => setEditStrokes(editing.strokes.slice(0, -1))}
                      >
                        Undo
                      </button>
                      <button
                        type="button"
                        className="ghost btn-sm"
                        disabled={editing.strokes.length === 0}
                        onClick={() => setEditStrokes([])}
                        title="Saving after this removes the drawing from the comment. The comment and its text stay."
                      >
                        Clear
                      </button>
                    </div>
                  )}
                  {error && <p className="err">{error}</p>}
                  <div className="row">
                    <button type="button" className="ghost btn-sm" onClick={cancelEdit}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="primary btn-sm"
                      disabled={busy}
                      onClick={() => void saveEdit(c.id, editing.body.trim())}
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : c.own && !c.resolved && !isOld ? (
                <div className="card-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="ghost btn-sm"
                    onClick={() => startEdit(c)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="danger btn-sm"
                    disabled={busy}
                    onClick={() => void deleteComment(c.id)}
                  >
                    Delete
                  </button>
                </div>
              ) : null
            }
          />
        </div>
      ) : active ? (
        <div className="panel">
          <div className="upload-panel">
            <h1>{active.name}</h1>
            <p>Nothing here yet. Content will appear here once it is shared.</p>
          </div>
        </div>
      ) : null}
      {pending && !isOld && (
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
            <button type="submit" className="primary" disabled={busy}>
              Post
            </button>
          </div>
        </form>
      )}
      {pendingSelection && !isOld && (
        <form className="comment-box" onSubmit={submitSelection}>
          <p className="on">
            Comment on: &ldquo;{pendingSelection.text.length > 80 ? `${pendingSelection.text.slice(0, 80)}…` : pendingSelection.text}&rdquo;
          </p>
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
            <button type="button" className="ghost" onClick={() => setPendingSelection(null)}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={busy}>
              Post
            </button>
          </div>
        </form>
      )}
      {pendingTime && !isOld && (
        <form className="comment-box" onSubmit={submitTime}>
          <p className="on">
            Comment at {fmtTime(pendingTime.timeSec)}
            {pendingTime.endTimeSec !== null ? ` – ${fmtTime(pendingTime.endTimeSec)}` : ""}
          </p>
          <div className="draw-toolbar">
            <button
              type="button"
              className={drawArmed ? "primary btn-sm" : "ghost btn-sm"}
              onClick={() => setDrawArmed((a) => !a)}
              title="While drawing, the player controls are covered. Stop drawing to use them."
            >
              {drawArmed ? "Stop drawing" : "Draw on frame"}
            </button>
            {drawArmed && (
              <span className="draw-tools">
                {(["rect", "arrow", "freehand"] as DrawingBrush[]).map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={drawBrush === b ? "ghost btn-sm active" : "ghost btn-sm"}
                    onClick={() => setDrawBrush(b)}
                    title={b === "rect" ? "Drag to draw a frame" : b === "arrow" ? "Drag to draw an arrow" : "Draw freely"}
                  >
                    {b === "rect" ? "Frame" : b === "arrow" ? "Arrow" : "Free"}
                  </button>
                ))}
                {DRAWING_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={drawColor === c ? "swatch active" : "swatch"}
                    style={{ background: c }}
                    onClick={() => setDrawColor(c)}
                    aria-label={`Draw in ${c}`}
                  />
                ))}
              </span>
            )}
            <span className="draw-count">
              {draftDrawing.length}/{MAX_DRAWING_STROKES}
            </span>
            <button
              type="button"
              className="ghost btn-sm"
              disabled={draftDrawing.length === 0}
              onClick={() => setDraftDrawing((d) => d.slice(0, -1))}
            >
              Undo
            </button>
            <button
              type="button"
              className="ghost btn-sm"
              disabled={draftDrawing.length === 0}
              onClick={() => setDraftDrawing([])}
            >
              Clear
            </button>
          </div>
          {pendingTime && (
            <label className="end-time-row">
              <span>Range end (optional)</span>
              <input
                value={endTimeDraft}
                onChange={(e) => setEndTimeDraft(e.target.value)}
                placeholder={`e.g. ${fmtTime(Math.min(pendingTime.timeSec + 7, 359940))}`}
                maxLength={12}
              />
            </label>
          )}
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
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setPendingTime(null);
                setEndTimeDraft("");
                setDraftDrawing([]);
                setDrawArmed(false);
              }}
            >
              Cancel
            </button>
            <button type="submit" className="primary" disabled={busy}>
              Post
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
