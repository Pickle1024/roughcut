"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { ShapedProject } from "@/lib/projects";

type WorkspaceProject = ShapedProject & { shareUrl?: string };

function shareUrlFor(project: WorkspaceProject): string {
  return `${typeof window === "undefined" ? "" : window.location.origin}/s/${project.shareToken}`;
}

export default function Workspace() {
  const [loading, setLoading] = useState(true);
  const [authed, setAuthed] = useState(false);
  const [projects, setProjects] = useState<WorkspaceProject[]>([]);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [newName, setNewName] = useState("");
  const [actionError, setActionError] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/projects");
    if (res.status === 401) {
      setAuthed(false);
      setProjects([]);
      return;
    }
    if (!res.ok) {
      setActionError("Could not load projects.");
      return;
    }
    const data = (await res.json()) as { projects: WorkspaceProject[] };
    setProjects(data.projects);
    setAuthed(true);
  }

  useEffect(() => {
    load()
      .catch(() => setActionError("Could not load projects."))
      .finally(() => setLoading(false));
  }, []);

  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoginError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (res.status === 204) {
      setPassword("");
      await load();
      return;
    }
    setLoginError(res.status === 401 ? "Wrong password." : "Sign-in failed. Try again.");
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthed(false);
    setProjects([]);
  }

  async function createProject(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setActionError("");
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName }),
    });
    if (!res.ok) {
      setActionError(res.status === 400 ? "Project name is required (1–120 chars)." : "Could not create the project.");
      return;
    }
    setNewName("");
    await load();
  }

  async function renameProject(id: string, name: string) {
    setActionError("");
    const res = await fetch(`/api/projects/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      setActionError("Could not rename the project (1–120 chars).");
      return;
    }
    setEditing(null);
    await load();
  }

  async function deleteProject(project: WorkspaceProject) {
    setActionError("");
    const confirmed = window.confirm(
      `Delete project "${project.name}"? Its comments and uploaded files are removed. This cannot be undone.`
    );
    if (!confirmed) return;
    const res = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
    if (!res.ok && res.status !== 404) {
      setActionError("Could not delete the project.");
      return;
    }
    await load();
  }

  async function resetToken(project: WorkspaceProject) {
    setActionError("");
    const confirmed = window.confirm(
      `Reset the share link for "${project.name}"? The old link stops working immediately.`
    );
    if (!confirmed) return;
    const res = await fetch(`/api/projects/${project.id}/share-token`, { method: "POST" });
    if (!res.ok) {
      setActionError("Could not reset the share link.");
      return;
    }
    await load();
  }

  async function copyLink(project: WorkspaceProject) {
    try {
      await navigator.clipboard.writeText(shareUrlFor(project));
      setCopiedId(project.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      setActionError("Could not access the clipboard.");
    }
  }

  if (loading) {
    return <div className="center-note">Loading…</div>;
  }

  if (!authed) {
    return (
      <div className="page">
        <header className="topbar">
          <strong>Roughcut</strong>
          <span className="badge">Workspace</span>
        </header>
        <form className="login-card" onSubmit={signIn}>
          <h1>Sign in</h1>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            autoFocus
          />
          {loginError && <p className="err">{loginError}</p>}
          <button type="submit" className="primary">
            Sign in
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="topbar">
        <strong>Roughcut</strong>
        <span className="badge">Workspace</span>
        <span className="badge">{projects.length} project{projects.length === 1 ? "" : "s"}</span>
        <button type="button" className="ghost topbar-action" onClick={signOut}>
          Sign out
        </button>
      </header>
      <div className="workspace">
        <form className="new-project" onSubmit={createProject}>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New project name"
            maxLength={120}
          />
          <button type="submit" className="primary">
            New project
          </button>
        </form>
        {actionError && <p className="err action-err">{actionError}</p>}
        {projects.length === 0 && (
          <p className="center-note">No projects yet. Create one to get a share link.</p>
        )}
        <div className="project-list">
          {projects.map((p) => {
            const totalUnresolved = p.deliverables.reduce((n, d) => n + d.unresolved, 0);
            return (
              <div key={p.id} className="project-card">
                {editing?.id === p.id ? (
                  <form
                    className="rename-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void renameProject(p.id, editing.name);
                    }}
                  >
                    <input
                      value={editing.name}
                      onChange={(e) => setEditing({ id: p.id, name: e.target.value })}
                      maxLength={120}
                      autoFocus
                    />
                    <button type="submit" className="primary">
                      Save
                    </button>
                    <button type="button" className="ghost" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </form>
                ) : (
                  <div className="project-title">
                    <h3>{p.name}</h3>
                    <button type="button" className="link-btn" onClick={() => setEditing({ id: p.id, name: p.name })}>
                      Rename
                    </button>
                  </div>
                )}
                <div className="project-meta">
                  <span className="badge">
                    {totalUnresolved} unresolved
                  </span>
                  {p.deliverables.map((d) => (
                    <span key={d.kind} className="badge subtle">
                      {d.kind.toLowerCase()} v{d.versions.length}
                    </span>
                  ))}
                  <span className="meta-date">
                    Created {new Date(p.createdAt).toLocaleDateString("en-US")}
                  </span>
                </div>
                <div className="share-row">
                  <input readOnly value={shareUrlFor(p)} onFocus={(e) => e.currentTarget.select()} />
                  <a className="ghost open-link" href={`/projects/${p.id}`}>
                    Open
                  </a>
                  <button type="button" className="ghost" onClick={() => void copyLink(p)}>
                    {copiedId === p.id ? "Copied" : "Copy link"}
                  </button>
                  <button type="button" className="ghost" onClick={() => void resetToken(p)}>
                    Reset link
                  </button>
                  <button type="button" className="danger" onClick={() => void deleteProject(p)}>
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
