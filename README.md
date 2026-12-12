# Roughcut

![Roughcut: a client's review page for a film, with a drawing and timed comments, beside a storyboard comment](docs/hero.png)

Roughcut is a small, self-hosted review tool for video production work. One
editor shares deliverables with a client through a private link; the client
comments on exact spots — text selections, image pins, video timestamps and
freehand drawings — and approves versions when they are right. There is no
account system and no billing: a single shared editor password on one side, a
no-login share link on the other.

It is built for a single editor working with one or a few clients — a freelance
video editor, a small studio, an in-house team reviewing rough cuts — not for
large teams. A typical round looks like this: the editor uploads an outline, an
HTML storyboard and a rough cut; the client leaves anchored comments over the
course of a day; the editor resolves them, uploads the next version, and the
client approves. Repeat until every deliverable is approved.

## Tech stack

| Layer      | Choice                                            |
| ---------- | ------------------------------------------------- |
| Framework  | Next.js 16.4.5 (App Router), React 19.3.0         |
| Language   | TypeScript 5, styled with plain CSS               |
| ORM        | Prisma 6 (`@prisma/client`)                       |
| Database   | PostgreSQL 17 (`postgres:17-alpine`)              |
| Runtime    | Node 22 (`node:22-alpine`)                        |
| Deployment | Docker Compose (two services: `db` and `app`)     |
| Testing    | Playwright 1.65.2 (pinned browser image), `pg` for the browser suites' direct DB checks |

There are no other runtime dependencies — uploads, session handling, the
sandbox CSP and the drawing/selection overlays are all in this repo.

## Configuration

Copy `.env.example` to `.env` and set at least the editor password. All
variables:

| Variable           | Required | What it does                                                                                                                                                                                                                             | Safe example                                            |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `EDITOR_PASSWORD`  | yes      | The single editor password. Login issues a session cookie backed by a `Session` row; logout revokes it. Required — the stack refuses to start without it.                                                                                | `EDITOR_PASSWORD=use-a-long-random-string`              |
| `POSTGRES_USER`    | no       | Postgres user (default `roughcut`).                                                                                                                                                                                                      | `roughcut`                                              |
| `POSTGRES_PASSWORD`| no       | Postgres password (default `roughcut`). The database has no host port beyond `127.0.0.1:5433`, so it is only reachable from the compose network and the local machine.                                                                   | anything long and random                                |
| `POSTGRES_DB`      | no       | Database name (default `roughcut`).                                                                                                                                                                                                      | `roughcut`                                              |
| `DATABASE_URL`     | no       | Connection string for **host-side tools only** (`npx prisma migrate dev`, `prisma studio` — the db port is published on `localhost:5433`). The app container assembles its own URL from the `POSTGRES_*` variables inside Compose.       | `postgresql://roughcut:roughcut@localhost:5433/roughcut` |
| `FILES_DIR`        | no       | Directory inside the app container where uploaded version files are written (default `/data/files`), mounted as the `files` volume.                                                                                                       | `/data/files`                                           |
| `APP_URL`          | no       | Public base URL used to build the `shareUrl` field returned by the API. Leave unset and the workspace UI assembles share links from `window.location.origin` instead. Set it when the port map differs from the internal origin.         | `http://localhost:3000`                                 |

One further variable, `HOSTNAME: 0.0.0.0`, is pinned inside
`docker-compose.yml` and should not be moved to `.env`: Next's standalone
server otherwise binds to the container id, which makes the app unreachable
from itself (the seed script relies on reaching it from inside the container).

## Getting started from a fresh clone

Requirements: Docker with Compose. Nothing else — no local Node, database or
browser install.

```sh
git clone <this repo> && cd roughcut
cp .env.example .env            # then set EDITOR_PASSWORD
docker compose up --build -d    # first build takes a few minutes
```

Migrations: **yes, they run automatically** — the app container's entrypoint
runs `prisma migrate deploy` against the database before every start, so a
fresh clone (or a pulled change with new migrations) needs no manual migration
step. The database itself starts empty.

Seed the demo project:

```sh
docker compose exec app node prisma/seed.mjs
```
This creates a fictional "Fernhill Coffee launch" project entirely through the
running app's own API — three deliverables with versions, eleven client
comments
from "Maya" (selections, an image pin, timeline points and ranges, one drawing)
and an approval. Re-running it is safe; it skips when the project exists and
prints the two URLs you need:

- **Editor**: `http://localhost:3000/` — sign in with `EDITOR_PASSWORD`, the
  workspace lists projects; a project's detail page is
  `http://localhost:3000/projects/<id>`.
- **Client**: `http://localhost:3000/s/<token>` — the share link, shown in the
  workspace with a copy button (and printed by the seed script).

## A walkthrough of the main flow

Using the seeded project as the example — replace it with your own project and
files to do a real round.

**Editor side** (`http://localhost:3000/`, sign in first):

1. Open the workspace. The seeded "Fernhill Coffee launch" appears with its
   share link and a copy button.
2. Open the project. Three deliverables are already set up in the panel bar —
   **Outline** (text, `.md` up to 2 MB), **Storyboard** (HTML, `.html` up to
   25 MB) and **Film** (video, `.mp4` up to 200 MB, H.264). To build this from
   scratch instead: create a project, quick-add the three deliverables, and
   use "Upload new version" on each — every upload creates a new version
   (v1, v2, …) with an optional note. Each deliverable tab also has a menu
   with Rename, Move left/right and Delete (deleting a deliverable removes
   its versions, comments and uploaded files).
3. Look at what Maya left: the Outline tab shows v2 with a green
   "Approved by Maya" banner; switching the version dropdown to v1 shows her
   three resolved comments as cards. The Storyboard tab has four comments —
   two text selections, a pin on the box image, one general note. The Film tab
   has four comments — three on the timeline (0:02, 0:04–0:06, 0:09) plus one
   general note — and the 0:09 one carries a red rectangle drawn around the
   kraft box and the bean bags on the right of the end card. Click the card to
   jump there and see the drawing.
4. Your job as the editor: resolve comments while working through them
   (each card has the controls), upload the next version when a deliverable
   needs changes, and reopen an approved version if the client locked it too
   early ("Reopen for comments" on the banner). Back in the workspace, each
   project row has Copy link, Reset link (invalidates the old share URL),
   Rename and Delete (deleting a project removes its comments and uploaded
   files).

**Client side** (open the share link in a second browser profile or a private
window to act as the client):

1. The link opens the project with no login — the browser keeps a local
   client token, which is how the app remembers "your" comments: your own
   unresolved comments carry Edit (inline) and Delete (with a confirm)
   buttons; nobody else's can be touched.
2. On the **Outline**: select a passage — a Comment button appears above the
   selection; click it and post. The quote is attached to the comment.
3. On the **Storyboard**: select text as before; hover an image and a Comment
   button appears at its top-right corner (pins at the image centre), or click
   a specific spot on the image to pin exactly there.
4. On the **Film**: pause anywhere and use "Comment at 0:04"; drag along the
   timeline for a range; or draw on the paused frame — rectangle, arrow or
   freehand — and attach it.
5. When a version looks right, "Approve this version" locks it (the banner
   shows who approved and when). The editor can reopen it, upload the next
   version, and the stage strip ("1 of 3 deliverables approved") tracks
   progress until everything is approved.

## Data persistence

All state lives in two named volumes: `db-data` (PostgreSQL data) and `files`
(uploaded version files, mounted at `FILES_DIR`).

- `docker compose down` followed by `docker compose up -d` keeps both volumes —
  projects, comments and uploads all survive. Stopping and starting never
  touches them.
- `docker compose down -v` **deletes both volumes**: every row and every
  uploaded file is gone. Only use it when you mean to wipe everything (the
  test runner does exactly that, on its own throwaway copies of these
  volumes).

Backups are therefore a matter of copying those two volumes (or a
`pg_dump` plus the files directory) while the stack is stopped.

## Architecture

```mermaid
flowchart TB
    subgraph B["Browsers"]
        direction TB
        E["Editor workspace<br/>(/ — password login,<br/>session cookie)"]
        C["Client share page<br/>(/s/token — no login,<br/>local client token)"]
        F["Sandboxed iframe<br/>(version file,<br/>sandbox: allow-scripts)"]
        C --- F
    end

    subgraph A["Next.js app container (node:22)"]
        direction TB
        P["Pages<br/>/ · /projects/:id · /s/:token"]
        R["API routes<br/>/api/auth · /api/projects ·<br/>/api/share/:token · /api/comments"]
        PR["Prisma client"]
        S["Storage module<br/>(writes uploads to FILES_DIR)"]
        P --> PR
        P --> S
        R --> PR
        R --> S
        PR --> DB[("PostgreSQL 17<br/>volume: db-data")]
        S --> FS[("Files volume<br/>version files")]
    end

    E -->|"fetch: pages +<br/>cookie-authenticated API"| A
    C -->|"fetch: share-token API<br/>x-roughcut-token header"| A
    F -.->|"GET version file<br/>(CSP-sandboxed response)"| R
```

How data moves:

- **Editor requests** carry a session cookie. Login stores a random token in
  the browser and only its SHA-256 hash in a `Session` row (7-day expiry), so
  logout can actually revoke access.
- **Client requests** carry the share token in the URL plus an
  `x-roughcut-token` header — a 32-byte random value generated once per
  browser and kept in `localStorage`; comments store only its hash, which is
  how "your own comments" are identified without any login.
- **Uploads** are read fully into memory (`file.arrayBuffer()`) — the reason
  for the 200 MB video cap — then written into the files volume under a UUID
  file name; the database keeps the metadata (`fileName`, `byteSize`,
  `durationSec` parsed from the mp4, version number, note). There is no
  per-version delete: deleting a deliverable (from its tab menu) or a project
  (from the workspace) removes its comments and uploaded files along with it.
- **Rendering version files**: text and HTML are both served by the same
  version-file route and displayed on the client page inside the sandboxed
  iframe — a stored `.md` (kept as-is in the volume) is converted to a full
  HTML document on the fly, with the same overlay script injected. Video does
  not go through an iframe: it streams from the same route family with HTTP
  Range support into a native `<video>` element on the page.

**Why the HTML goes into a sandbox**: a client's storyboard is untrusted
input — it is arbitrary HTML from the outside world. Three layers contain it.
The upload route refuses files with external links (422), so a file cannot
point at anything else; the version-file response carries a strict CSP
(`default-src 'none'`, plus a sandbox directive and `no-store`); and the
iframe is created with `sandbox="allow-scripts"` — the file's own scripts may
run (that is what powers the selection capture and pin placement) but the
frame has an opaque origin: no same-origin access to the app, no storage, no
top-level navigation. The overlay script that Roughcut injects talks to the
parent page only via `postMessage`.

## Data model

```mermaid
erDiagram
    Project ||--o{ Deliverable : "has"
    Deliverable ||--o{ Version : "has"
    Version ||--o{ Comment : "receives"

    Project {
        string id PK "cuid"
        string name
        string shareToken UK "32 random bytes, base64url"
        datetime createdAt
    }
    Deliverable {
        string id PK "cuid"
        string name "unique per project"
        enum format "TEXT | HTML | VIDEO"
        int position
        string projectId FK "cascade on delete"
    }
    Version {
        string id PK "cuid"
        int number "unique per deliverable"
        string fileName "original name"
        string filePath "UUID name in the files volume"
        int byteSize
        string note "optional"
        float durationSec "mp4 only"
        datetime approvedAt
        string approvedByName
        datetime createdAt
        string deliverableId FK "cascade on delete"
    }
    Comment {
        string id PK "cuid"
        string versionId FK "cascade on delete"
        string authorTokenHash "sha256 of the client token"
        string authorName
        string body
        string anchorPath "element path (element comments)"
        string anchorText "quote (selection comments)"
        float anchorX "pin, percent (image comments)"
        float anchorY "pin, percent"
        json anchorRange "selection range snapshot"
        float timeSec "timeline point"
        float endTimeSec "timeline range end"
        json drawing "strokes on a video frame"
        datetime resolvedAt
        datetime createdAt
        datetime updatedAt
        }
    Session {
        string tokenHash PK "sha256 of the cookie token"
        datetime expiresAt
        datetime createdAt
    }
```

A project holds user-named deliverables — up to 12 per project, several per
format allowed (two videos is fine; the quick-add Outline/Storyboard/Final
film buttons are just presets). Each deliverable holds append-only versions;
comments attach to a version and anchor themselves in at most one way
(element path, selection range, image pin, timeline point/range, drawing —
which fields are set depends on the comment type). Approval state lives on the
version (`approvedAt`, `approvedByName`). `Session` stands apart: it backs the
editor's login cookie and is unrelated to the content tables.

## Testing

The test suite runs against a throwaway stack of its own — separate compose
project, database and file volume on port 3001 — and tears everything down
when done, so the workspace stack and its data are never touched. Docker is
the only requirement; the first run pulls the Playwright image (~2 GB).

```sh
npm test                    # everything: API + real-browser suites
bash scripts/test.sh        # same thing
bash scripts/test.sh --api-only   # skip the browser suites (much faster)
```

A run ends with a summary line like `API 147/147 passed, Browser 129/129
passed` and always ends with the throwaway stack destroyed. Every suite
creates the projects it needs through the app's API and deletes them
afterwards.

## Future work

- **Large videos**: move uploads to direct-to-object-storage with presigned
  URLs and server-side transcoding/proxy renditions, instead of multipart
  through the app (the current cap is 200 MB, H.264 only).
- **Comment attachments**: let a client attach a file (a logo, a subtitle
  file) to a comment.
- **Editors commenting too**: today comments are a client feature and the
  editor's side is resolve/upload/reopen; let the editor annotate as well.
- **AI agents in the review loop**: a scripted "client" that watches a cut and
  posts anchored comments (continuity, pacing, caption checks) for the human
  to confirm.

## How this was built

Roughcut was developed with the Viber Coding Agent — the author steered, and
every step (features, fixes, the test suite) was implemented in Viber sessions
against the real Docker stack. [`DEVLOG.md`](DEVLOG.md) records that process
one entry per step: what changed, why, and what testing found. The demo
assets in `prisma/seed-assets/` (the outline, the storyboard HTML and the
sample film) and the header image `docs/hero.png` (a mockup of the
app's interface around an AI-generated sample frame) were prepared by the author outside Viber;
everything else in
this repository was written in those sessions. Further design notes live in
[`docs/SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md).

## License

See [LICENSE](LICENSE).
