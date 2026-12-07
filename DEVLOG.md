# DEVLOG

One entry per step, written after browser testing. Facts only.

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
