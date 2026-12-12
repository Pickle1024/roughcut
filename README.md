# Roughcut

A small self-hosted review tool for video production work: an editor shares
rough cuts with clients, clients comment and approve, editors revise. Built for
one editor; there is no account system, just a shared editor password.

## What it does

- The editor signs in with `EDITOR_PASSWORD` and creates projects. Each project
  has deliverables in three formats — text (`.md`), HTML storyboards and video —
  each holding a stack of versions.
- Clients open a share link (`/s/<token>`), read and comment: text selections
  in HTML deliverables, image pins, timeline points and ranges on video, plus
  freehand drawings on video frames. No account — the browser keeps a local
  client token.
- When a client is happy they approve the version; the editor can reopen it,
  upload the next version, and the stage strip tracks what is approved.

## Running

Docker is the only requirement.

```sh
cp .env.example .env       # set EDITOR_PASSWORD (and APP_URL if port-mapped)
docker compose up --build -d
```

The app is on http://localhost:3000. The first build takes a few minutes;
after that `docker compose up -d` restarts it.

### Seeding a demo project

With the stack running:

```sh
docker compose exec app node prisma/seed.mjs
```

creates a fictional "Fernhill Coffee launch" project — one outline, one
storyboard, one film, and a set of comments and approvals — entirely through
the app's own API. Re-running it is safe (it skips when the project exists).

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
