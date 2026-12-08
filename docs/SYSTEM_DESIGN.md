# System Design

Roughcut is a single-editor tool for collecting client feedback on deliverables (outline, HTML script, video) through a private share link. Everything is one Next.js app backed by PostgreSQL and a files volume, all running in Docker Compose.

## Architecture

```mermaid
flowchart LR
    subgraph B["Browsers"]
        direction TB
        E["Editor workspace<br/>(password login)"]
        C["Client page<br/>(share token, no login)"]
        F["Sandboxed iframe<br/>(allow-scripts only)"]
        C --- F
        E --- F
    end

    subgraph D["Docker Compose"]
        direction LR
        A["Next.js app<br/>(pages + API)"]
        P["Prisma"]
        PG[("PostgreSQL")]
        S["Storage module"]
        V[("Volume:<br/>original files")]
        A --> P --> PG
        A --> S --> V
    end

    E -->|upload / resolve / reset link| A
    C -->|view / comment / approve| A
    A -->|serve file + sandbox CSP| F
    F -.->|postMessage only| C
```

Docker Compose contains the Next.js app, PostgreSQL, and the files volume. The two browser roles stay outside; each embeds the same sandboxed iframe component (client: view and comment; editor: preview and jump-to-anchor), deliberately outside the trust boundary.

## Responsibilities

- **Editor workspace** — password-protected dashboard where the editor creates projects, adds deliverables (name + format + order, max 12 per project), uploads versions with a short note (video uploads are stored raw, must be H.264/avc1, duration read from the mp4 header), resolves comments, and resets the share link.
- **Client page** — no-login page behind a share token where the client views each deliverable's latest version (older versions read-only via a dropdown), comments without any mode switch (a persistent input box in the sidebar for whole-version comments, selecting a passage of text or hovering/clicking a picture for anchored comments, pausing the video or dragging the comment timeline for time comments), sees the per-deliverable stage strip, sees which older versions still have unresolved comments, and approves the latest version through an inline confirm box (no native dialogs).
- **Sandboxed iframe** — renders the uploaded HTML (or converted text deliverable) with `sandbox="allow-scripts"` and no other privileges; reports click positions and text-selection ranges (element paths + textContent offsets, with the range re-resolved and verified against the stored quote when comments are restored) to the parent via postMessage and receives jump-to-anchor commands back, with all messages treated as untrusted UI hints, never as data.
- **Next.js app** — the only writer of state: validates every request (anchor shape by format, version lock, tokens), enforces the three-tier external-link rule at upload, and serves files with a sandboxing CSP header.
- **Prisma** — typed query layer over the four tables; carries no business rules.
- **PostgreSQL** — single source of truth for projects, deliverables, versions, comments, and tokens.
- **Storage module + volume** — stores original uploads only (`.md` / `.html` / `.mp4`) under per-project directories; text-to-HTML conversion and overlay injection happen at serve time, video is streamed with Range support, and all file I/O goes through this one module.

## API (v1)

Editor routes authenticate with a session cookie; client routes carry the share token in the path, so the link alone grants access. A revoked or wrong token always returns 404, so a reset link is indistinguishable from one that never existed. No response ever includes `authorTokenHash` — the browser keeps its raw token locally and the server compares hashes only. Sessions are database rows: a login generates a random token (the cookie carries it; only its SHA-256 is stored, in `Session`, with a 7-day expiry), every editor request looks the cookie's hash up in that table, and logout deletes the row — so a cookie is a revocable per-login credential, not a value derived from the password. The API builds share URLs from the `APP_URL` environment variable; when it is unset the responses omit `shareUrl` and the workspace UI assembles the link itself from `window.location.origin` (it never reads the field).

**Editor (session cookie)**

| Method | Path | Success | Errors |
|---|---|---|---|
| POST | `/api/auth/login` | 204, session cookie | 400 malformed, 401 wrong password |
| POST | `/api/auth/logout` | 204, session cookie cleared | 401 |
| GET | `/api/projects` | JSON list of projects with per-deliverable unresolved counts | 401 |
| GET | `/api/projects/:id` | 200, project JSON: deliverables (name, format, position) with versions (including note), comments, unresolved counts | 401, 404 |
| POST | `/api/projects` | 201, project JSON + share URL | 400 invalid name, 401 |
| PATCH | `/api/projects/:id` | 200, updated project (rename) | 400, 401, 404 |
| DELETE | `/api/projects/:id` | 204; DB rows and volume directory removed | 401, 404 |
| POST | `/api/projects/:id/share-token` | 200, new share URL (old one dies immediately) | 401, 404 |
| POST | `/api/projects/:id/deliverables` | 201, deliverable JSON `{ name, format }`; appended at the end of the tab order | 400 invalid name/format or over the 12-per-project limit, 401, 404, 409 duplicate name |
| PATCH | `/api/projects/:id/deliverables/:deliverableId` | 200, deliverable JSON; accepts `{ name?, move?: "up"\|"down" }` — format is immutable | 400, 401, 404, 409 duplicate name |
| DELETE | `/api/projects/:id/deliverables/:deliverableId` | 204; versions and comments cascade, then the versions' files are removed from the volume | 401, 404 |
| POST | `/api/projects/:id/deliverables/:deliverableId/versions` | 201, version JSON; multipart file + optional `note` (≤500 chars, multiline); rules depend on the deliverable's format: TEXT `.md`/`.markdown` ≤2 MB, HTML `.html` ≤25 MB with external-link check, VIDEO `.mp4` ≤200 MB (ftyp + avc1 codec sniffed, duration parsed from the mvhd box) | 400 bad file or non-H.264 codec, 401, 404, 413 too large, 422 external links rejected (URL list in body) |
| GET | `/api/projects/:id/comments` | JSON list, filterable by status and version; video comments carry `timeSec` / `endTimeSec` | 401, 404 |
| PATCH | `/api/comments/:id` | 200, comment JSON (`resolved` set/unset — works on archived versions) | 400, 401, 404 |
| POST | `/api/projects/:id/versions/:versionId/reopen` | 200, version JSON (`approvedAt` and `approvedByName` cleared, comments unlocked) | 401, 404, 409 not latest or not approved |
| GET | `/api/versions/:id/file` | file stream with sandbox CSP headers (converted text / injected HTML / mp4 with Range support, 206 Partial Content) | 401, 404 |

**Client (share token in path)**

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/api/share/:token` | 200, page payload: project name, stage status, deliverables (name, format, position) with version list (including note) and latest pointers, unresolved counts; empty deliverables are included so the client sees the planned tabs | 404 invalid or revoked token |
| GET | `/api/share/:token/versions/:versionId/comments` | 200, JSON list of comments for that version (pins + list); never includes `authorTokenHash` | 404 |
| GET | `/api/share/:token/versions/:versionId/file` | file stream with sandbox CSP headers, same serving rules as editor route | 404 |
| POST | `/api/share/:token/versions/:versionId/comments` | 201, comment JSON; `anchor` is optional — omit (or `null`) for a general comment on the whole version; text/HTML also accept `anchor.selection` (`{startPath, startOffset, endPath, endOffset, text}`) for a comment on a selected passage | 400 invalid anchor for this version's kind, drawing without a time anchor, 404, 409 version approved or superseded (archived) |
| PATCH | `/api/share/:token/comments/:id` | 200, comment JSON; accepts `body` always, and `drawing` on video comments (same validation as create; `null` or an empty stroke list removes the drawing; omitted = keep). Time and element anchors are not editable. Only the commenter's own unresolved comments on the latest unlocked version | 400 (invalid body/drawing, drawing on text/HTML comment), 404 (not theirs), 409 version approved or superseded or comment resolved |
| DELETE | `/api/share/:token/comments/:id` | 204; only the commenter's own unresolved comments | 404, 409 version approved or superseded |
| POST | `/api/share/:token/versions/:versionId/approve` | 200, version JSON (`approvedAt` set, `approvedByName` recorded, version locked; repeated approvals are idempotent and return the stored state) | 400 missing client token or name, 404, 409 not the latest version |

Comment and anchor validation happens server-side on every write: the anchor is optional (all anchor/time fields null = general comment on the whole version, allowed for every format); when present it must match the parent version's deliverable format (element fields for text/HTML image comments, `anchor.selection` for text/HTML selection comments, time fields for video with bounds against the version's duration; path length/depth; end after start); a drawing is only accepted on video comments that carry a time anchor; approving with unresolved comments is allowed and counted server-side. A version with a newer sibling is archived: client writes on it — comment, edit, delete, approve — return 409, and the editor can only reopen the latest version.

## Key flows

Client comments on an image in the HTML, then the editor jumps back to it from the sidebar:

```mermaid
sequenceDiagram
    participant P as Client page
    participant F as Sandboxed iframe
    participant A as API
    participant E as Editor workspace

    Note over F: overlay script injected at serve time
    F->>F: client clicks an image
    F->>F: capture element path, text snapshot, pin position
    F-->>P: postMessage(anchor) — untrusted hint
    P->>A: POST /api/share/:token/versions/:v/comments
    A->>A: validate token, anchor kind, bounds, version not locked or archived
    A->>A: insert comment (authorTokenHash = sha-256 of browser token)
    A-->>P: 201 comment
    P->>P: draw pin on the element box
    Note over E: sidebar picks the comment up on next load (no push)
    E->>E: editor clicks the comment
    E-->>F: postMessage(jump to anchorPath)
    F->>F: scroll to the element and highlight
```

The editor uploads V2, the client approves it:

```mermaid
sequenceDiagram
    participant E as Editor workspace
    participant A as API
    participant S as Storage module + volume
    participant P as Client page

    E->>A: POST /api/projects/:id/deliverables/:deliverableId/versions (multipart)
    A->>A: external-link check (three tiers) — 422 with URL list on rejection
    A->>S: write file to temp path, then final location
    A->>A: insert Version (number = previous + 1)
    A-->>E: 201 version JSON — V1 and its comments now archived read-only
    Note over P: same share link, client reloads — V2 is latest
    P->>A: GET /api/share/:token
    A-->>P: V2 payload + V1 unresolved count
    P->>P: approve dialog (inline confirm; names N unresolved on V2)
    P->>A: POST /api/share/:token/versions/:v2/approve (authorName)
    A->>A: check V2 is latest (already-approved approvals are idempotent)
    A->>A: set approvedAt and approvedByName, lock comments
    A-->>P: 200 version JSON (locked) — stage advances
```

## Data model

```mermaid
erDiagram
    PROJECT ||--o{ DELIVERABLE : contains
    DELIVERABLE ||--o{ VERSION : contains
    VERSION ||--o{ COMMENT : receives
    SESSION {
        string tokenHash PK "sha-256 of the cookie token"
        datetime expiresAt "7 days after login"
        datetime createdAt
    }

    PROJECT {
        string   id PK
        string   name
        string   shareToken "plaintext, unique - the share link"
        datetime createdAt
    }
    DELIVERABLE {
        string id PK
        string   name "editor-chosen, unique per project - the tab label"
        enum     format "TEXT / HTML / VIDEO - immutable after creation"
        int      position "tab order, normalized 0..n-1"
        string   projectId FK
    }
    VERSION {
        string   id PK
        int      number "1, 2, 3 - unique per deliverable"
        string   fileName
        string   filePath "original file in volume"
        int      byteSize
        string   note "optional upload note, max 500 chars, multiline"
        float    durationSec "video only"
        datetime approvedAt "null = awaiting approval; set = locked"
        string   approvedByName "who approved, shown on the version; null until approved"
        datetime createdAt
        string   deliverableId FK
    }
    COMMENT {
        string   id PK
        string   versionId FK
        string   authorTokenHash "sha-256 of the browser token"
        string   authorName
        string   body
        string   anchorPath "text/HTML: element path (image comments); null = general or selection comment"
        string   anchorText "text/HTML: quote — clicked element snapshot or selected passage"
        float    anchorX "pct within clicked element"
        float    anchorY "pct within clicked element"
        json     anchorRange "text/HTML selection comments: {startPath, startOffset, endPath, endOffset} (offsets into each element's textContent)"
        float    timeSec "video: start; null on general comments"
        float    endTimeSec "video: optional end"
        json     drawing "video only, nullable: strokes (brush + color + pct point list)"
        datetime resolvedAt "null = unresolved"
        datetime createdAt
        datetime updatedAt
    }
```

Deliverables are created by the editor with a name unique per project (database unique constraint on `(projectId, name)`) and a format fixed at creation; tab order is the `position` column, normalized to 0..n-1 by the API after every create, delete and move. A comment's anchor must match its parent version's deliverable format (element fields, selection range, or time fields for video) or be absent entirely for a general comment on the whole version, and is validated in the API — shapes and bounds only, no ordering comparison between the range's start and end paths (the iframe resolves both positions and treats collapsed or unresolvable ranges as "not found"). Selection anchors store the exact range plus the quote (whitespace-collapsed, ≤500 chars) in `anchorText`; because version files are immutable, the viewer rebuilds the highlight deterministically from the offsets and verifies the rebuilt text against the stored quote — on mismatch it refuses to draw a misplaced highlight and says so on the comment card. Approving a version (client action, on the latest version only, with the client's name recorded in `approvedByName`) sets `approvedAt`, which locks new comments; approving again is a no-op. The editor can reopen only the latest approved version, clearing both fields; older (archived) versions stay read-only regardless. Both sides show a stage strip computed purely from each deliverable's latest version: approved / awaiting / no files yet, with per-deliverable unresolved counts on the editor side only. Deleting a deliverable cascades to its versions and comments in the database first, then removes the recorded files from the volume; deleting a project cascades everything and then removes the project's directory.

`Session` is infrastructure, not a domain entity: one row per editor login, keyed by the SHA-256 of the cookie token (the raw token is never stored), expired rows pruned on the next login. Rotating `EDITOR_PASSWORD` does not invalidate existing sessions — delete the table's rows to force re-login everywhere.

## Failure cases

- **An H.265/HEVC MP4 is uploaded** — The upload route walks the moov box to the video track's sample entry and accepts only `avc1`; anything else (hvc1/hev1, or no video track) is rejected with 400 and the editor is told to export as H.264 MP4. This keeps uploads decodable by every client browser instead of relying on per-machine HEVC support.
- **Video comment with no time, or end before start** — Rejected with 400 by the API validator: `timeSec` must fall within the version's duration, and `endTimeSec`, when present, must be greater than `timeSec`. Every write goes through the API, so no database CHECK is needed in v1.
- **A comment is being written while someone else approves** — Both are ordinary writes, so the worst case is one lost or one extra comment, never corruption: if the comment lands before the approval commits, it shows up as unresolved on the approved version; if the version is already locked, the API returns 409 and the client keeps the draft. Concurrent approvals use a conditional update (`approvedAt IS NULL`), so only the first takes effect.
- **File write fails after the DB row is in, or files outlive their deletion** — Rows and files are kept consistent by ordering, not transactions: uploads write the file before inserting the row; deleting a deliverable or a project commits the database cascade first, then removes the recorded files, so a failure can only leave an orphan file (harmless, sweepable), never a row pointing at nothing.
- **Upload interrupted halfway** — The request body is written to a temp path and moved into its final location before the row is inserted, so an aborted upload leaves nothing but a swept temp file; the client simply sees that the upload failed.
- **Malicious script inside an uploaded HTML** — Assume it runs and design so that does not matter: the sandboxed iframe has no same-origin or storage access, the file response's CSP blocks every external request, and its postMessages are untrusted UI hints — state changes only through the API after server-side validation.
