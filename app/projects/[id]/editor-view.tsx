"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import DeliverableViewer, { type ViewerComment } from "@/components/DeliverableViewer";
import StageBar from "@/components/StageBar";
import { fmtDateTime } from "@/lib/format";

type EditorDeliverable = {
  id: string;
  name: string;
  format: "TEXT" | "HTML" | "VIDEO";
  position: number;
  versions: { id: string; number: number; note: string | null; approvedAt: string | null; approvedByName: string | null; durationSec: number | null; unresolved: number }[];
  unresolved: number;
};

type EditorProject = {
  id: string;
  name: string;
  deliverables: EditorDeliverable[];
};

type EditorComment = ViewerComment & { versionId: string; versionNumber: number; drawing?: unknown };

const FORMAT_RULES = {
  TEXT: { accept: ".md,.markdown", ext: /\.(md|markdown)$/i, maxBytes: 2 * 1024 * 1024, sizeLabel: "max 2 MB", label: ".md" },
  HTML: { accept: ".html", ext: /\.html$/i, maxBytes: 25 * 1024 * 1024, sizeLabel: "max 25 MB", label: ".html" },
  VIDEO: { accept: ".mp4", ext: /\.mp4$/i, maxBytes: 200 * 1024 * 1024, sizeLabel: "max 200 MB", label: ".mp4" },
} as const;

const EMPTY_TEXT: Record<EditorDeliverable["format"], string> = {
  TEXT: "Upload the content as a markdown file (.md, max 2 MB).",
  HTML: "Upload the page as a single-file HTML export (.html, max 25 MB).",
  VIDEO: "Upload the film as an mp4 (h264) file (.mp4, max 200 MB).",
};

const QUICK_ADD: { name: string; format: EditorDeliverable["format"] }[] = [
  { name: "Outline", format: "TEXT" },
  { name: "Storyboard", format: "HTML" },
  { name: "Final film", format: "VIDEO" },
];

export default function EditorProjectView({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<EditorProject | null>(null);
  const [status, setStatus] = useState<"loading" | "unauthorized" | "missing" | "ready">("loading");
  const [comments, setComments] = useState<EditorComment[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<Record<string, string | undefined>>({});
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newFormat, setNewFormat] = useState<EditorDeliverable["format"]>("TEXT");
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [actionError, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [fontWarnings, setFontWarnings] = useState<string[]>([]);
  const [pendingUpload, setPendingUpload] = useState<{ deliverableId: string; fileName: string; file: File } | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const loadProject = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}`, { cache: "no-store" });
    if (res.status === 401) {
      setStatus("unauthorized");
      return null;
    }
    if (res.status === 404) {
      setStatus("missing");
      return null;
    }
    if (!res.ok) throw new Error("failed");
    const data = (await res.json()) as { project: EditorProject };
    setProject(data.project);
    setStatus("ready");
    return data.project;
  }, [projectId]);

  const loadComments = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/comments`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { comments: EditorComment[] };
      setComments(data.comments);
    }
  }, [projectId]);

  useEffect(() => {
    loadProject()
      .then((p) => {
        if (p) return loadComments();
      })
      .catch(() => setError("Could not load the project."));
  }, [loadProject, loadComments]);

  const deliverables = project?.deliverables ?? [];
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
  const versionComments = selected ? comments.filter((c) => c.versionId === selected.id) : [];
  const unresolvedCount = versionComments.filter((c) => !c.resolved).length;
  const activeIndex = active ? deliverables.findIndex((d) => d.id === active.id) : -1;
  // While on the latest version: older versions that still have unresolved comments.
  const olderUnresolved =
    latest && selected?.id === latest.id
      ? versionsDesc.filter((v) => v.number < latest.number && v.unresolved > 0)
      : [];
  const selectedApproved = Boolean(selected?.approvedAt);

  async function createDeliverable(name: string, format: EditorDeliverable["format"]) {
    setError("");
    const res = await fetch(`/api/projects/${projectId}/deliverables`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, format }),
    });
    if (res.status === 201) {
      const data = (await res.json()) as { deliverable: { id: string } };
      setAdding(false);
      setNewName("");
      setActiveId(data.deliverable.id);
      await loadProject();
    } else if (res.status === 409) {
      setError(`A deliverable named "${name.trim()}" already exists.`);
    } else if (res.status === 400) {
      setError("Could not add it: name must be 1-60 characters, max 12 deliverables per project.");
    } else if (res.status === 401) {
      setStatus("unauthorized");
    } else {
      setError("Could not add the deliverable.");
    }
  }

  async function renameDeliverable(id: string, name: string) {
    setError("");
    const res = await fetch(`/api/projects/${projectId}/deliverables/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.ok) {
      setRenaming(false);
      setMenuOpen(false);
      await loadProject();
    } else if (res.status === 409) {
      setError(`A deliverable named "${name.trim()}" already exists.`);
    } else {
      setError("Could not rename (1-60 characters).");
    }
  }

  async function moveDeliverable(id: string, move: "up" | "down") {
    setError("");
    setMenuOpen(false);
    const res = await fetch(`/api/projects/${projectId}/deliverables/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ move }),
    });
    if (res.ok) await loadProject();
    else setError("Could not reorder the tabs.");
  }

  async function deleteDeliverable(d: EditorDeliverable) {
    setError("");
    setMenuOpen(false);
    const confirmed = window.confirm(
      `Delete "${d.name}"? Its ${d.versions.length} version${d.versions.length === 1 ? "" : "s"}, all comments and the uploaded files are removed. This cannot be undone.`
    );
    if (!confirmed) return;
    const res = await fetch(`/api/projects/${projectId}/deliverables/${d.id}`, { method: "DELETE" });
    if (res.ok || res.status === 404) {
      await loadProject();
      await loadComments();
    } else {
      setError("Could not delete the deliverable.");
    }
  }

  async function upload(file: File, deliverable: EditorDeliverable, note: string | null) {
    setError("");
    const rule = FORMAT_RULES[deliverable.format];
    if (!rule.ext.test(file.name)) {
      setError(
        deliverable.format === "TEXT"
          ? "Text deliverables take a .md or .markdown file."
          : deliverable.format === "HTML"
            ? "HTML deliverables take a .html file."
            : "Video deliverables take an .mp4 file."
      );
      return;
    }
    if (file.size > rule.maxBytes) {
      setError(`The file is too large (${rule.sizeLabel}).`);
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      if (note) form.set("note", note);
      const res = await fetch(`/api/projects/${projectId}/deliverables/${deliverable.id}/versions`, {
        method: "POST",
        body: form,
      });
      if (res.status === 201) {
        const data = (await res.json()) as { version: { id: string }; warnings?: string[] };
        setFontWarnings(data.warnings ?? []);
        setSelectedVersion((prev) => ({ ...prev, [deliverable.id]: data.version.id }));
        setActiveId(deliverable.id);
        await loadProject();
        await loadComments();
      } else if (res.status === 413) {
        setError(`The file is too large (${rule.sizeLabel}).`);
      } else if (res.status === 422) {
        const data = (await res.json()) as { urls?: string[] };
        setError(
          `Upload rejected: ${data.urls?.length ?? 0} external reference(s) would not load. Fix them and re-export a self-contained file:\n${(data.urls ?? []).join("\n")}`
        );
      } else if (res.status === 401) {
        setStatus("unauthorized");
      } else if (res.status === 400) {
        const data = (await res.json().catch(() => ({}))) as { status?: string };
        setError(
          data.status === "codec_unsupported"
            ? "Please export as H.264 MP4."
            : "The file was rejected. Check the format and try again."
        );
      } else {
        setError("Could not upload the file. Try again.");
      }
    } catch {
      setError("Could not upload the file. Try again.");
    } finally {
      setUploading(false);
      setPendingUpload(null);
      setNoteDraft("");
      if (fileRef.current) {
        fileRef.current.value = "";
        delete fileRef.current.dataset.deliverableId;
      }
    }
  }

  async function toggleResolved(c: EditorComment) {
    setError("");
    const res = await fetch(`/api/comments/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resolved: !c.resolved }),
    });
    if (res.ok) {
      await loadComments();
      await loadProject();
    } else {
      setError("Could not update the comment.");
    }
  }

  async function reopenVersion(versionId: string) {
    setError("");
    const res = await fetch(`/api/projects/${projectId}/versions/${versionId}/reopen`, {
      method: "POST",
    });
    if (res.ok) {
      await loadProject();
    } else if (res.status === 401) {
      setStatus("unauthorized");
    } else if (res.status === 409) {
      setError("Could not reopen: only the latest approved version can be reopened.");
    } else {
      setError("Could not reopen the version.");
    }
  }

  function pickFile(deliverable: EditorDeliverable) {
    const input = fileRef.current;
    if (!input) return;
    input.accept = FORMAT_RULES[deliverable.format].accept;
    input.dataset.deliverableId = deliverable.id;
    input.click();
  }

  function renameForm() {
    return (
      <form
        className="rename-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (renameValue.trim() && active) void renameDeliverable(active.id, renameValue.trim());
        }}
      >
        <input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={60} autoFocus />
        <button type="submit" className="primary btn-sm">
          Save
        </button>
        <button type="button" className="ghost btn-sm" onClick={() => setRenaming(false)}>
          Cancel
        </button>
      </form>
    );
  }

  if (status === "loading") {
    return <div className="center-note">Loading…</div>;
  }
  if (status === "unauthorized") {
    return (
      <div className="page">
        <header className="topbar">
          <strong>Roughcut</strong>
        </header>
        <p className="center-note">
          Please <Link href="/">sign in</Link> to open this project.
        </p>
      </div>
    );
  }
  if (status === "missing" || !project) {
    return <div className="center-note">This project does not exist.</div>;
  }

  return (
    <div className="page">
      <header className="topbar">
        <Link href="/" className="spike-home">
          ← Workspace
        </Link>
        <strong>{project.name}</strong>
        {deliverables.length > 0 && (
          <span className="tabs">
            {deliverables.map((d) => (
              <span key={d.id} className={d.id === active?.id ? "tab-wrap active" : "tab-wrap"}>
                <button type="button" className="tab" onClick={() => setActiveId(d.id)}>
                  {d.name}
                </button>
                {d.id === active?.id && (
                  <button
                    type="button"
                    className="tab-menu-btn"
                    aria-label={`Menu for ${d.name}`}
                    onClick={() => setMenuOpen((open) => !open)}
                  >
                    ⋯
                  </button>
                )}
              </span>
            ))}
            <button
              type="button"
              className="tab tab-add"
              aria-label="Add deliverable"
              title="Add deliverable"
              onClick={() => {
                setAdding((a) => !a);
                setMenuOpen(false);
              }}
            >
              +
            </button>
          </span>
        )}
        {selected && <span className="badge topbar-action">{unresolvedCount} unresolved</span>}
      </header>
      {deliverables.length > 0 && (
        <StageBar
          showOpen
          items={deliverables.map((d) => {
            const vs = [...d.versions].sort((a, b) => b.number - a.number);
            const l = vs[0];
            return l
              ? {
                  name: d.name,
                  state: l.approvedAt ? ("approved" as const) : ("awaiting" as const),
                  open: l.unresolved,
                }
              : { name: d.name, state: "empty" as const };
          })}
        />
      )}
      {menuOpen && active && (
        <>
          <div className="menu-overlay" onClick={() => setMenuOpen(false)} />
          <div className="tab-menu">
            <button
              type="button"
              onClick={() => {
                setRenameValue(active.name);
                setRenaming(true);
                setMenuOpen(false);
              }}
            >
              Rename
            </button>
            <button
              type="button"
              disabled={activeIndex <= 0}
              onClick={() => void moveDeliverable(active.id, "up")}
            >
              Move left
            </button>
            <button
              type="button"
              disabled={activeIndex >= deliverables.length - 1}
              onClick={() => void moveDeliverable(active.id, "down")}
            >
              Move right
            </button>
            <button type="button" className="menu-danger" onClick={() => void deleteDeliverable(active)}>
              Delete
            </button>
          </div>
        </>
      )}
      {fontWarnings.length > 0 && (
        <p className="warn-banner" title={fontWarnings.join("\n")}>
          Uploaded with {fontWarnings.length} external font link{fontWarnings.length === 1 ? "" : "s"}. Fonts are
          blocked at view time, so clients see system fallback fonts. {fontWarnings[0]}
          {fontWarnings.length > 1 ? ` (+${fontWarnings.length - 1} more)` : ""}
        </p>
      )}
      {actionError && <p className="err action-err pre-wrap">{actionError}</p>}
      <input
        ref={fileRef}
        type="file"
        style={{ display: "none" }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          const deliverableId = e.target.dataset.deliverableId;
          const deliverable = deliverables.find((d) => d.id === deliverableId);
          if (file && deliverable) {
            setPendingUpload({ deliverableId: deliverable.id, fileName: file.name, file });
            setNoteDraft("");
          }
        }}
      />
      {pendingUpload && (
        <form
          className="comment-box upload-note-box"
          onSubmit={(e) => {
            e.preventDefault();
            const deliverable = deliverables.find((d) => d.id === pendingUpload.deliverableId);
            const note = noteDraft.trim();
            if (deliverable && note.length <= 500) {
              void upload(pendingUpload.file, deliverable, note || null);
            }
          }}
        >
          <p className="on">
            New version for &ldquo;{deliverables.find((d) => d.id === pendingUpload.deliverableId)?.name}&rdquo;: {pendingUpload.fileName}
          </p>
          <textarea
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="Version note (optional) — what should the client check, what changed?"
            maxLength={500}
            rows={3}
            autoFocus
          />
          {actionError && <p className="err pre-wrap">{actionError}</p>}
          <div className="row">
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setPendingUpload(null);
                setNoteDraft("");
              }}
            >
              Cancel
            </button>
            <button type="submit" className="primary" disabled={uploading}>
              {uploading ? "Uploading…" : "Upload"}
            </button>
          </div>
        </form>
      )}
      {deliverables.length === 0 ? (
        <div className="panel">
          <div className="upload-panel">
            <h1>Set up this project</h1>
            <p>Add the deliverables you want to share with the client. You can rename, reorder and delete them later.</p>
            <div className="quick-add">
              {QUICK_ADD.map((q) => (
                <button
                  key={q.name}
                  type="button"
                  className="ghost"
                  disabled={uploading}
                  onClick={() => void createDeliverable(q.name, q.format)}
                >
                  + {q.name} ({q.format === "TEXT" ? "text" : q.format === "HTML" ? "HTML page" : "video"})
                </button>
              ))}
            </div>
            {adding ? (
              <form
                className="add-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newName.trim()) void createDeliverable(newName.trim(), newFormat);
                }}
              >
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Name, e.g. Robot scene test"
                  maxLength={60}
                  autoFocus
                />
                <select
                  value={newFormat}
                  onChange={(e) => setNewFormat(e.target.value as EditorDeliverable["format"])}
                >
                  <option value="TEXT">Text (markdown)</option>
                  <option value="HTML">HTML page</option>
                  <option value="VIDEO">Video</option>
                </select>
                <button type="submit" className="primary">
                  Add
                </button>
                <button type="button" className="ghost" onClick={() => setAdding(false)}>
                  Cancel
                </button>
              </form>
            ) : (
              <button type="button" className="link-btn" onClick={() => setAdding(true)}>
                Add your own deliverable
              </button>
            )}
          </div>
        </div>
      ) : adding ? (
        <div className="panel">
          <div className="upload-panel">
            <h1>Add a deliverable</h1>
            <form
              className="add-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (newName.trim()) void createDeliverable(newName.trim(), newFormat);
              }}
            >
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name, e.g. Robot scene test"
                maxLength={60}
                autoFocus
              />
              <select
                value={newFormat}
                onChange={(e) => setNewFormat(e.target.value as EditorDeliverable["format"])}
              >
                <option value="TEXT">Text (markdown)</option>
                <option value="HTML">HTML page</option>
                <option value="VIDEO">Video</option>
              </select>
              <button type="submit" className="primary">
                Add
              </button>
              <button type="button" className="ghost" onClick={() => setAdding(false)}>
                Cancel
              </button>
            </form>
          </div>
        </div>
      ) : active && selected ? (
        <div className="panel">
          <div className="panel-bar">
            {renaming ? (
              renameForm()
            ) : (
              <>
                <select
                  className="version-select"
                  value={selected.id}
                  onChange={(e) =>
                    setSelectedVersion((prev) => ({ ...prev, [active.id]: e.target.value }))
                  }
                  aria-label={`${active.name} version`}
                >
                  {versionsDesc.map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.number}
                      {v.id === latest?.id ? " · latest" : ""}
                      {v.approvedAt ? " · approved" : ""}
                      {v.unresolved > 0 ? ` · ${v.unresolved} open` : ""}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="ghost panel-bar-action"
                  disabled={uploading}
                  onClick={() => pickFile(active)}
                >
                  {uploading
                    ? "Uploading…"
                    : `Upload new version of ${active.name} (${FORMAT_RULES[active.format].label})`}
                </button>
              </>
            )}
          </div>
          {selectedApproved && selected && (
            <div className="version-banners">
              <div className="approved-banner">
                <span className="approved-line">
                  Approved by {selected.approvedByName ?? "the client"} · {fmtDateTime(selected.approvedAt as string)}
                </span>
                <button
                  type="button"
                  className="ghost btn-sm"
                  onClick={() => void reopenVersion(selected.id)}
                >
                  Reopen for comments
                </button>
              </div>
            </div>
          )}
          {olderUnresolved.length > 0 && (
            <div className="version-banners">
              {olderUnresolved.map((v) => (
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
            </div>
          )}
          {selected.note && <div className="note-line">{selected.note}</div>}
          <DeliverableViewer
            key={selected.id}
            fileUrl={`/api/versions/${selected.id}/file`}
            comments={versionComments}
            captureEnabled={false}
            format={active.format}
            durationSec={selected.durationSec}
            emptyHint={<p className="empty">No comments on this version yet.</p>}
            cardActions={(c) => (
              <div className="card-actions" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className={c.resolved ? "ghost btn-sm" : "primary btn-sm"}
                  onClick={() => void toggleResolved(c)}
                >
                  {c.resolved ? "Reopen" : "Mark resolved"}
                </button>
              </div>
            )}
          />
        </div>
      ) : active ? (
        <div className="panel">
          {renaming && <div className="panel-bar">{renameForm()}</div>}
          <div className="upload-panel">
            <h1>{active.name}</h1>
            <p>{EMPTY_TEXT[active.format]}</p>
            <button type="button" className="primary" disabled={uploading} onClick={() => pickFile(active)}>
              {uploading
                ? "Uploading…"
                : `Upload first version of ${active.name} (${FORMAT_RULES[active.format].label})`}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
