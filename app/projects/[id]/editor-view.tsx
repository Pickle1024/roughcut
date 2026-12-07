"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import DeliverableViewer, { type ViewerComment } from "@/components/DeliverableViewer";

type EditorProject = {
  id: string;
  name: string;
  deliverables: {
    kind: string;
    versions: { id: string; number: number; approvedAt: string | null; unresolved: number }[];
    unresolved: number;
  }[];
};

type EditorComment = ViewerComment & { versionId: string; versionNumber: number };

const MAX_OUTLINE_BYTES = 2 * 1024 * 1024;

export default function EditorProjectView({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<EditorProject | null>(null);
  const [status, setStatus] = useState<"loading" | "unauthorized" | "missing" | "ready">("loading");
  const [comments, setComments] = useState<EditorComment[]>([]);
  const [uploadError, setError] = useState("");
  const [uploading, setUploading] = useState(false);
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

  async function upload(file: File) {
    setError("");
    if (!/\.(md|markdown)$/i.test(file.name)) {
      setError("The outline must be a .md or .markdown file.");
      return;
    }
    if (file.size > MAX_OUTLINE_BYTES) {
      setError("The file is too large (max 2 MB).");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch(`/api/projects/${projectId}/deliverables/outline/versions`, {
        method: "POST",
        body: form,
      });
      if (res.status === 201) {
        await loadProject();
        await loadComments();
      } else if (res.status === 413) {
        setError("The file is too large (max 2 MB).");
      } else if (res.status === 401) {
        setStatus("unauthorized");
      } else {
        setError("Could not upload the outline. Try again.");
      }
    } catch {
      setError("Could not upload the outline. Try again.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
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

  const outline = project.deliverables.find((d) => d.kind === "OUTLINE");
  const latest = outline?.versions.reduce<number>((n, v) => Math.max(n, v.number), 0) ?? 0;
  const latestVersion =
    latest > 0 ? outline?.versions.find((v) => v.number === latest) : undefined;
  const versionComments = latestVersion
    ? comments.filter((c) => c.versionId === latestVersion.id)
    : [];
  const unresolvedCount = versionComments.filter((c) => !c.resolved).length;

  return (
    <div className="page">
      <header className="topbar">
        <Link href="/" className="spike-home">
          ← Workspace
        </Link>
        <strong>{project.name}</strong>
        {latestVersion && (
          <span className="badge">
            Outline v{latestVersion.number}
          </span>
        )}
        {latestVersion && (
          <span className="badge">
            {unresolvedCount} unresolved
          </span>
        )}
        <label className="mode topbar-action">
          <input
            ref={fileRef}
            type="file"
            accept=".md,.markdown"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            className="ghost"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            {uploading ? "Uploading…" : latestVersion ? "Upload new version" : "Upload outline (.md)"}
          </button>
        </label>
      </header>
      {uploadError && <p className="err action-err">{uploadError}</p>}
      {latestVersion ? (
        <DeliverableViewer
          fileUrl={`/api/versions/${latestVersion.id}/file`}
          comments={versionComments}
          modeOn={false}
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
      ) : (
        <div className="upload-panel">
          <h1>No outline yet</h1>
          <p>Upload the outline as a markdown file (.md, max 2 MB). The client sees it on the share link.</p>
          <button type="button" className="primary" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? "Uploading…" : "Choose file"}
          </button>
        </div>
      )}
    </div>
  );
}
