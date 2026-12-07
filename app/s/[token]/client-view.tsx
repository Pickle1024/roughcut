"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import DeliverableViewer, { type ViewerAnchor, type ViewerComment } from "@/components/DeliverableViewer";

type SharePayload = {
  project: { name: string };
  deliverables: {
    kind: string;
    versions: { id: string; number: number; approvedAt: string | null; createdAt: string }[];
    latestVersionId: string | null;
    unresolved: number;
  }[];
};

type ClientComment = ViewerComment & { own: boolean };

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
  const [versionId, setVersionId] = useState<string | null>(null);
  const [comments, setComments] = useState<ClientComment[]>([]);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState<ViewerAnchor | null>(null);
  const [modeOn, setModeOn] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);

  useEffect(() => {
    const t = loadOrCreateClientToken();
    setClientToken(t);
    const savedName = localStorage.getItem("roughcut:name");
    if (savedName) setName(savedName);
    fetch(`/api/share/${token}`, { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 404) {
          setNotFound(true);
          return;
        }
        if (!res.ok) throw new Error("failed");
        const data = (await res.json()) as SharePayload;
        setPayload(data);
        const outline = data.deliverables.find((d) => d.kind === "OUTLINE");
        if (outline?.latestVersionId) {
          setVersionId(outline.latestVersionId);
          return loadComments(t, outline.latestVersionId);
        }
      })
      .catch(() => setError("Could not load this project. Try refreshing."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const loadComments = useCallback(async (t: string, vid: string) => {
    const res = await fetch(`/api/share/${token}/versions/${vid}/comments`, {
      headers: { "x-roughcut-token": t },
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { comments: ClientComment[] };
      setComments(data.comments);
    }
  }, [token]);

  function toggleMode() {
    setModeOn((on) => !on);
  }

  function onPick(anchor: ViewerAnchor) {
    setPending(anchor);
    setBody("");
    setError("");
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

  async function saveEdit(commentId: string, next: string) {
    if (!clientToken) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/share/${token}/comments/${commentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-roughcut-token": clientToken },
        body: JSON.stringify({ body: next }),
      });
      if (res.ok) {
        setEditing(null);
        if (versionId) await loadComments(clientToken, versionId);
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
    if (!clientToken) return;
    if (!window.confirm("Delete this comment?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/share/${token}/comments/${commentId}`, {
        method: "DELETE",
        headers: { "x-roughcut-token": clientToken },
      });
      if (res.ok || res.status === 404) {
        if (versionId) await loadComments(clientToken, versionId);
      } else if (res.status === 409) {
        setError("This comment can no longer be deleted.");
      } else {
        setError("Could not delete the comment.");
      }
    } finally {
      setBusy(false);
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

  const outline = payload.deliverables.find((d) => d.kind === "OUTLINE");
  const unresolved = payload.deliverables.reduce((n, d) => n + d.unresolved, 0);

  return (
    <div className="page">
      <header className="topbar">
        <strong>{payload.project.name}</strong>
        <span className="badge">Shared review</span>
        {versionId && <span className="badge">Outline v{outline?.versions.find((v) => v.id === versionId)?.number}</span>}
        {unresolved > 0 && <span className="badge">{unresolved} open</span>}
        {versionId && (
          <label className="mode">
            <span>Comment mode</span>
            <button
              type="button"
              role="switch"
              aria-checked={modeOn}
              className="switch"
              onClick={toggleMode}
            >
              <span className="knob" />
            </button>
          </label>
        )}
      </header>
      {versionId && outline?.latestVersionId ? (
        <DeliverableViewer
          fileUrl={`/api/share/${token}/versions/${versionId}/file`}
          comments={comments}
          pending={pending}
          modeOn={modeOn}
          onPick={onPick}
          emptyHint={
            <p className="empty">
              Turn on comment mode, then click any heading, sentence or image to leave the first comment.
            </p>
          }
          cardActions={(c) =>
            editing?.id === c.id ? (
              <div className="card-actions" onClick={(e) => e.stopPropagation()}>
                <textarea
                  value={editing.body}
                  onChange={(e) => setEditing({ id: c.id, body: e.target.value })}
                  maxLength={2000}
                  autoFocus
                />
                {error && <p className="err">{error}</p>}
                <div className="row">
                  <button type="button" className="ghost btn-sm" onClick={() => setEditing(null)}>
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
            ) : c.own && !c.resolved ? (
              <div className="card-actions" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="ghost btn-sm" onClick={() => setEditing({ id: c.id, body: c.body })}>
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
      ) : (
        <p className="center-note">Nothing to review yet. The outline will appear here once it is uploaded.</p>
      )}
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
            <button type="submit" className="primary" disabled={busy}>
              Post
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
