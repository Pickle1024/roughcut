# DEVLOG

One entry per step, written after browser testing. Facts only.

## Step 2 — database, Docker and editor workspace (2026-12-07)

Done:

- Docker Compose runs the app (Next.js 16 standalone image, node:22-alpine) and PostgreSQL, with two named volumes: `roughcut_db-data` for the database and `roughcut_files` for uploads (`/data/files`). Postgres is published on `127.0.0.1:5433` to avoid clashing with an existing local PostgreSQL.
- Prisma schema has the four agreed tables (Project, Deliverable, Version, Comment) with the two unique constraints; initial migration `20261207070633_init` was generated with `migrate dev` against the real database. The app container runs `prisma migrate deploy` at startup.
- `.env.example` holds example values only (`EDITOR_PASSWORD`, Postgres credentials, `DATABASE_URL`, `FILES_DIR`); compose reads `.env`. `/api/health` smoke route pings the database and ensures the files directory.
- Editor workspace at `/`: password sign-in and sign-out (sha256 comparison with timing-safe equal, signed httpOnly cookie, 7 days), project list, create, rename, delete with confirmation (database rows first, then the project directory in the files volume), copy share link, reset share link with confirmation. The Step 1 spike moved to `/spike`.
- Every API call logs one line (`[api] METHOD route status note`) with static route names; passwords and tokens never appear in logs.

Fixed during this step:

- Runner image: copying only the Prisma packages broke the CLI with MODULE_NOT_FOUND (missing transitive deps); the Dockerfile now copies the full `node_modules` from the deps stage.
- The server built share URLs from the request origin, which inside the container is the container hostname; share links are now built client-side from `window.location.origin`.

Tested, passed:

- Empty-environment run: `cp .env.example .env`, `docker compose up --build` — migrations applied; after restarting the containers the data and the probe file in the files volume were still there.
- API matrix via curl: wrong password 401, unauthenticated GET 401, login 204, create 201, rename 200, token rotation yields a different token, detail 200, delete 204 with the list empty afterwards, logout 204 and the session no longer valid.
- Log leak check: the password and both token values were grepped against container logs, zero hits.
- Browser test of the workspace: sign in/out, create, copy link, reset link, rename, delete with confirm dialog.

## Step 1 — sandbox annotation spike (2026-12-07)

Done:

- Scaffolded a minimal Next.js 16 + TypeScript app (app/, lib/). No database, no Docker.
- `/api/file` reads the storyboard HTML from `materials/`, injects the overlay script, and serves it with `Content-Security-Policy: sandbox allow-scripts`. Default file `2-storyboard-v1.html`, `?file=` override restricted to that directory.
- Overlay script captures element path, text snapshot and an element-relative pin position on click, reports to the parent via postMessage. Parent validates every message (shape, length, bounds) before use.
- Comments are stored in memory (`/api/comments` GET/POST) and are lost on restart — spike scope.
- Iframe is sized to its full content height and reports size changes, so the outer page does the scrolling and pins stay aligned. Clicking a pin or a sidebar entry scrolls the outer page to the element and highlights it in the iframe.

Tested, passed:

- Step 1 acceptance list: click-to-comment on title / sentence / image, correct pin placement, pin and sidebar jump-back with highlight, 375px viewport, sandbox isolation checked with a hand-edited HTML copy placed in materials/ (script runs, parent DOM and localStorage unreachable).
- API spot checks via curl: valid POST returns 201, malformed anchor and missing fields return 400, `?file=../` traversal rejected.

Changed after testing:

- Added a Comment mode toggle in the top bar, off by default. With mode off the page reads normally and no form pops up; clicks open the comment form only in mode on, and switching off discards an open form. Reason: click-anywhere capture made normal reading annoying.
