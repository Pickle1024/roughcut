# DEVLOG

One entry per step, written after browser testing. Facts only.

## Database-backed sessions and APP_URL share links (2026-12-08)

- Login used to set a cookie whose value was sha-256("roughcut-session-v1:" + EDITOR_PASSWORD) — a value derivable from the password forever, which logout could not revoke (it only cleared the browser's copy). Now each login inserts a `Session` row (random 32-byte token in the cookie, only its SHA-256 stored, 7-day expiry, expired rows pruned on the next login), `verifyEditor` looks the cookie's hash up in that table (it is async now; all call sites awaited), and logout deletes the row. Existing fixed-value cookies stop verifying at deploy — everyone logs in again once, nothing to migrate. Rotating `EDITOR_PASSWORD` no longer invalidates existing sessions; delete the table's rows to force re-login everywhere.
- `POST /api/projects` and the share-token route built `shareUrl` from the request origin, which behind the port map is the container hostname (`http://<container>:3000/s/…`) — and the workspace UI never read the field anyway, since it assembles the link from `window.location.origin`. Both routes now build it from `APP_URL` (trailing slash trimmed) and omit the field when it is unset; `APP_URL` is passed through in docker-compose.yml (`${APP_URL:-}`), documented in .env.example (`APP_URL=http://localhost:3000`), and set to the test stack's base in docker-compose.test.yml.
- docs/SYSTEM_DESIGN.md: the ER diagram gained the standalone `Session` entity, and the API section describes both changes (database-backed revocable sessions; `shareUrl` from `APP_URL`, or omitted).
- Tests: the API matrix gained five checks — shareUrl equals `APP_URL/s/<token>`, two logins issue different cookies, a fresh session authenticates, a logged-out cookie is rejected (401), and a psql-backdated expired cookie is rejected. Full battery on the isolated stack: 44 / 26 / 50 matrix, 34 / 27 / 12 / 38 / 4 browser — all green; `tsc` clean; the workspace stack was rebuilt.

## Step 5 — version approval, reopen and the stage strip (2026-12-08)

Done:

- Approve: `POST /api/share/:token/versions/:versionId/approve` with `{authorName}` — a client action on the latest version only. Records `approvedByName` + `approvedAt` (both columns existed since the init migration, no migration needed). Repeated approvals are idempotent and return the stored state. 400 without a client token or a valid name, 404 for a foreign version, 409 `not_latest` once a newer version exists. Client UI: an "Approve this version" button in the panel bar (latest and unlocked only) opens an inline confirm box — no `window.confirm`/`prompt` — that names the version's unresolved count when there is one, carries a name input prefilled from the stored comment name, and Confirm/Cancel; success refetches the payload.
- Reopen: `POST /api/projects/:id/versions/:versionId/reopen` — editor only, latest approved version only, one click without a confirm. Clears both approval fields; commenting unlocks through the existing guards. 401 without the editor cookie, 409 `not_approved` / `not_latest`.
- Approved visibility: a green banner renders above the content on both the client and the editor — "Approved by {name} · {localized date}" with "Comments are closed on this version." underneath — plus an "· approved" suffix in the version dropdown. On an old version that was approved back then, the green banner stacks above the amber old-version banner. The editor banner carries a "Reopen for comments" button. The round-2 amber content banner (viewer `contentNotice` prop) moved from inside the scroll area to panel-level banner rows, so it stays visible; the prop was removed.
- Old-version notices: while the latest version is open, both roles list every older version that still has unresolved comments — "v1 still has N unresolved comments." with a Review button that switches the version dropdown; the lines disappear as comments get resolved.
- Stage strip (shared `StageBar` component, both roles, read-only): "{X} of {Y} deliverables approved", or "Complete — all deliverables approved"; one chip per deliverable — approved / awaiting approval / not started, computed purely from each deliverable's latest version. Editor chips add "· N open" (unresolved on that latest version); client chips deliberately do not.
- Payloads: the share and editor payloads now carry `approvedByName` and a per-version unresolved count (the query include already computed the count; the editor shape already exposed it).

Test isolation:

- New `docker-compose.test.yml`: a separate compose project (`-p roughcut-test`) with its own volumes and network, the app on 127.0.0.1:3001, a throwaway Postgres with no host port, full teardown via `down -v`. Every automated suite in this step ran only against that stack; the workspace stack received no test writes and got only a rebuild.
- Why: earlier rounds' browser suites crashed mid-run, before reaching their cleanup steps, and left their test projects in the workspace — one film version carried the stale approved flag those suites set via psql, and the user opened that project and read the locked-version behavior as the video capture being broken (the incident in the entry below). Automated tests therefore never touch workspace data; they run against a throwaway stack that is destroyed afterwards.
- All test scripts now require `BASE` and `TEST_DB_CONTAINER` from the environment — the hardcoded localhost:3000 / workspace container / credentials are gone, so pointing a script at the workspace stack by accident fails fast.

Changed during manual testing:

1. The user found there was no way to upload a new version of a text deliverable. The panel-bar "Upload new version" button had been gated with `format !== "TEXT"` since the Step 4 video commit — Step 3's condition was `!== "VIDEO"` (video did not exist yet), and the Step 4 refactor swapped the condition while switching the label to the FORMAT_RULES list, dropping text deliverables from the UI. HTML and video were unaffected. The gate is removed: every format shows the button, and a check asserting it on the Outline tab joined the Step 5 browser suite.

Tested, passed (all on the isolated stack):

- Step 5 API matrix (26 checks): payload carries per-version unresolved and null approval fields before approval; approve without client token / without name / unknown version 400/404; approve 200 with name and timestamp; idempotent repeat returns the same timestamp; comment, general comment and own-comment delete on an approved version 409; editor resolve and reopen-comment on an approved version still 200; reopen without cookie 401, on a non-approved version 409 `not_approved`, on the approved latest 200 clearing both fields with commenting restored 201; approve and reopen of an archived v1 409 `not_latest`; v2 approvable; per-version unresolved counts stay per-version (v1 3, v2 0).
- Step 5 browser suite (26 checks, fresh project): client stage strip counts and chips (no "open" on the client); approve button on the latest; the confirm box names "still has 1 unresolved comment"; the banner shows who and when; capture is inert on the approved version (no selection button, closed footer); the dropdown shows "· approved"; the editor banner shows who approved and its stage chips carry open counts; Reopen clears the banner and the client comments again; the approve name is prefilled from the stored name on re-approve; uploading v2 after approval flips the chip back to awaiting and shows "v1 still has 2 unresolved comments · Review", which switches to v1 and stacks both banners there; no approve button on an archived version; the database ends with exactly one more approved row than the run started with.
- Regression on the isolated stack: general-comments matrix 39, general-comments browser 34 (script updated: the approved-version note assertion moved from the removed panel-bar note to the new banner), selection browser 12, selection mobile 4, edit-drawing browser 38, drawing PATCH matrix 50.
- Intermediate failures were test-script issues, not app bugs: the post-approval wait synchronized on a pre-existing card (a click does not await its POST — the pass now waits for the new card's text); an assertion expecting editor-only open counts on the client strip; a DOM-count check on a permanently-attached-but-hidden button instead of a visibility check; and a zsh loop harness that did not word-split the command string. A debug run that kept its project in the throwaway database made an absolute "exactly one approved row" assertion count two; the assertion is now relative.
- `tsc --noEmit` clean; the image builds and the stack comes up healthy.

## Selected-text comments, video-flag incident cleanup (2026-12-08)

Incident first, because it explains an app change in this entry:

- The previous entry's browser suite crashed mid-run several times during development, before reaching its cleanup step; those runs' leftover projects ("General-comments browser …") stayed in the workspace, and in four of them the film version carried the stale `approvedAt` flag the suite sets via psql for its approved-version checks. The workspace lists projects newest-first, so the top of the list was test debris. The user opened one of these projects, saw "Comment at" missing and the timeline inert on the film tab (exactly the locked-version behavior, correct by design — verified by driving the leftover project in real Chrome), and read it as the video capture being broken; the outline/storyboard tabs of the same project stayed open, matching what they reported.
- Fix: deleted the 12 leftover test projects via the API (the user's own manual-test projects kept); verified zero rows with `approvedAt` in the database. App change so a locked version can no longer be mistaken for a broken one: an amber "This version is approved. Comments are closed." / "This is an older version (vN). Comments are closed." banner now renders directly above the content in the viewer (`contentNotice` prop), in addition to the small panel-bar note.

Done:

- Selected-text comments on TEXT/HTML deliverables: selecting a passage shows a floating "Comment" button above the selection's first line (positioned to stay clear of the mobile system selection menu; the button prevents default on mousedown so clicking it does not collapse the selection). Clicking it snapshots the exact range — start/end element paths plus offsets into each element's `textContent` — and the quote (whitespace-collapsed, ≤500 chars), and sends them to the parent; the box header shows the quote. The snapshot survives the selection being cleared by typing.
- Storage: new nullable `Comment.anchorRange` JSONB column (migration `20261207110000_comment_anchor_range`); quote in `anchorText`. Server validation is shape and bounds only (paths ≤500 chars / 64 `>` segments, integer offsets 0..1,000,000, non-empty quote) with no ordering comparison between start and end paths; collapsed or unresolvable ranges are handled on restore, not rejected. Element comments, selection comments and general comments coexist; "general" now means no time AND no path AND no range. Selection comments are never general, keep the normal edit/delete rules, and PATCH keeps the range untouched.
- Restore: the viewer sends every stored range (plus the pending draft) to the iframe; the iframe resolves both positions via a TreeWalker, rebuilds the DOM range, and verifies the rebuilt text against the stored quote — only verified ranges report client-rects. The viewer draws amber highlight rectangles over the passage plus a pin on the first line; card/pin clicks scroll the viewer to the highlight. On mismatch or missing elements nothing is drawn and the card shows "Couldn't find this passage on the page". While the comment box is open the pending selection draws in blue (the native selection collapses as soon as the form takes focus).
- Window resize re-measures pins and highlights: the viewer re-sends both locate messages on resize.
- Hint and empty-state copy for text/HTML changed to "Select text to comment on a specific spot, or just write below." (video wording unchanged). Locked-version banner as above.

Changed during testing:

1. Protocol mismatch: the client sent the quote as `anchor.text` next to `anchor.selection` while the server looked for it inside the selection object — every post 400'd. Unified: the quote lives inside `anchor.selection` (`{startPath, startOffset, endPath, endOffset, text}`), the same shape the overlay script sends.
2. The selection button was measured while `display: none` (offsetHeight 0), landing flush on the selection instead of 35px above it. It is now shown first, then measured and positioned.
3. The preview iframe had no width rule, so it sat at the browser default 300px regardless of the window — content never filled the content area and never reflowed on resize (pre-existing layout bug caught by the resize check). `.viewer-inner iframe { width: 100%; display: block; border: 0; }`.

Tested, passed:

- API matrix extended to 39 checks: selection anchor 201 on TEXT and HTML with exact range round-trip (share and editor lists); negative offset, non-integer offset, empty quote, missing quote, path deeper than 64 segments, garbage selection, selection anchor on VIDEO all 400 `invalid_anchor`; start==end offsets accepted (shape only); own selection comment edit 200 keeps the range.
- Selection browser suite (Playwright, system Chrome, fresh project deleted after; 12 checks): a real mouse drag-select shows the Comment button above the selection; the box header carries the quote; the pending highlight draws while the box is open; posting renders card + amber highlight + pin; reload rebuilds both; resizing 1440→900 re-measures the highlight so it moves with its text (asserted on a heading far down the page that actually rewraps) with no false mismatch; editing the comment keeps the anchor; a server-side corrupted `endOffset` draws no highlight and the card says the passage could not be found.
- Mobile 375×812 (4 checks): button above the selection and inside the viewport, comment box inside the viewport, post and highlight work.
- Regression: general-comments browser suite 34/34 (script updated for the new text hint wording and for the second overlay button), edit-drawing browser 38/38, drawing PATCH matrix 50/50, general-comments API matrix 39/39. Intermediate failures were in the test scripts, not the app: an old expected hint string, a strict-mode two-button match after the selection button was added, and a stale frame handle after an in-suite reload ("browser has been closed").
- `tsc --noEmit` and `next build` clean; container rebuilt.

## Modeless commenting and general comments (2026-12-07)

Done:

- General comments: POST `/api/share/:token/versions/:id/comments` accepts a missing (or `null`) anchor for every format — all anchor/time fields stay null, no migration needed (the columns were already nullable). A drawing is only accepted on video comments that carry a time anchor: a drawing on an anchor-less video comment is 400 `drawing_needs_anchor`. Existing element/time anchor rules unchanged.
- Client sidebar: a persistent comment box at the bottom (name + body + Post) posts whole-version comments; on locked versions (archived or approved) it is replaced by "Comments are closed on this version." General comments render with a "General" badge and clicking them does not jump.
- Comment mode removed: the toggle is gone from the client page. The viewer prop is now `captureEnabled` — true on the client for unlocked latest versions, false for the editor (the editor preview shows no comment affordances at all). The panel bar now also says "This version is approved. Comments are closed." for approved latest versions.
- Image comments without a mode: the injected overlay shows a floating "Comment" button at the top-right of a hovered picture, and clicks are captured on pictures only — plain text clicks do nothing (the overlay no longer treats every block as a target, which is what the mode toggle used to guard). The button snapshots its target element, so the anchor survives the hover ending. On touch, tapping a picture opens the box directly.
- Timeline drag: pressing the comment timeline (not on a pin) and dragging creates a range — live blue preview band while dragging, below 0.5 s treated as accidental and ignored; the playhead never moves; the resulting end time is prefilled into the existing range-end input, which is now always visible in the comment box (previously single-point only) and stays editable/clearable. On locked versions capture, drag and the "Comment at" button are all inert.
- First-time hint: a dismissible line at the top of the sidebar, worded per format ("Pause the video to comment on a specific spot, or just write below." / "Click a picture to comment on that spot, or just write below."); × stores `roughcut:hint-dismissed` in localStorage. Empty-state copy rewritten without the mode language.

Changed during testing:

1. First cut dropped the drag range on submit: `submitTime` only read the range-end input, so a drag-created range posted as a single point. The drag now prefills that input (still editable/clearable) and the input row shows for every comment. Caught by the browser matrix ("range pin appears" failing), not by eyeballing.

Tested, passed:

- API matrix (node, tmp dir; fresh project, deleted after — see the incident note in the selection-comments entry about runs that crashed before their cleanup step; 25 checks): general comments 201 on TEXT/HTML/VIDEO with all anchor fields null, explicit `anchor: null` identical; drawing on an anchor-less video comment 400 `drawing_needs_anchor`; drawing with a time anchor 201; drawing on TEXT 400; element/time anchors unchanged (201/400 as before); empty body/name 400; share and editor comment lists carry general comments with null anchors and leak no token/hash; other-token PATCH 404; own edit 200 keeping the null anchor; resolve 200 → edit 409 → reopen 200; general comment on an archived version 409 `version_locked`; delete own general 204.
- Browser (Playwright, system Chrome; fresh project per run, deleted after; 34 checks): no mode toggle anywhere; hint text follows the active format (text → picture → video variants); general post clears the box and renders the badge; clicking a general card does not seek the video; hovering a picture shows the Comment button, clicking it opens the anchored box and posts a pin; clicking text opens nothing; a paused video shows "Comment at 0:15" with no mode; the timeline drag shows the preview band, opens "Comment at 0:20 – 0:29" and posts a range pin; tiny drags are ignored; drags never move the playhead; hint dismissal survives a reload; on an archived version and on an approved version (flag set/cleared via psql — the approve UI is Step 5) the footer is closed and capture button/drag are inert; the editor preview shows no Comment button on hover while the editor sidebar shows general comments (badge) and can resolve them; 375px keeps hint, footer box and drag usable.
- Regression on the changed code: the edit-drawing browser suite (38 checks) and the drawing PATCH matrix (50 checks) re-ran green.
- Intermediate failures were in the test scripts, not the app: an upload helper missing `await` on `.json()`, a badge assertion fighting CSS `text-transform`, drags starting on an existing pin, tab selections after reloads, and the editor page not being signed in. One initial matrix run failed during setup before debug prints existed; the unchanged script then passed three consecutive full runs, so it was treated as a harness flake and not reproduced.
- `tsc --noEmit` and `next build` clean.

## Step 4 — editing the drawing on posted video comments (2026-12-07)

Done:

- PATCH `/api/share/:token/comments/:id` now accepts `drawing` on video comments with exactly the create-time validation (brush names, fixed palette, 2-point rect/arrow, 500-point freehand, 12 strokes, 32 KB, percent bounds): a new drawing replaces the old one, `null` or an empty stroke list removes it, omitting the field keeps it. Removing the drawing keeps the comment, its body and its time anchor; anchor/time fields sent in a PATCH body are ignored. `drawing` on TEXT/HTML comments is rejected `drawing_not_supported` (a bare `null` stays a no-op there, matching POST). The own / unresolved / latest-version guards are unchanged (404, `comment_resolved`, `version_locked`). Prisma detail: clearing a nullable JSON column needs `Prisma.DbNull`, not a bare `null`.
- Client edit flow: Edit on a video comment seeks the video back to the comment's second and pauses (new `jumpRequest` prop on the viewer) and preloads the saved strokes into the draft. The card edit box gains the new-comment draw toolbar (arm toggle, brushes, palette, n/12 counter, Undo, Clear); the draft overlay replaces the saved overlay while editing. Save sends the draft (empty → drawing removed, so Clear + Save deletes the drawing and the comment stays with text only); Cancel discards draft changes and the saved drawing stays server-side.
- The edit draft is anchored to the comment's second (`anchoredSec` on the pending drawing): while editing, the draft overlay hides whenever the video is more than 0.25 s away from that second — by scrubbing or by playback — and a "Back to m:ss" button appears under the player; clicking it seeks back, pauses, and the overlay shows again. The create-flow protections are untouched: the seek-with-draft confirm and the play auto-pause stay gated on the new-comment time, so editing neither nags on seek nor blocks playback.

Changed during manual testing:

1. First cut had a dedicated "Remove drawing" button next to Clear in the edit toolbar. Removed after a manual pass: Clear + Save already deletes the drawing, and one button fewer reads cleaner. A tooltip on Clear states that saving after it removes the drawing.
2. First cut let the edit-draft overlay float over whatever frame the video was on after a seek, which misreads as feedback about that frame. Replaced by the anchored-second behavior above.

Tested, passed:

- API matrix (node script, tmp dir, fresh project deleted after): body-only PATCH round-trips the drawing byte-identical; replacement round-trips exact; 13 invalid-drawing shapes (bad brush/color, 1- or 3-point rect, single-point freehand, out-of-bounds and non-numeric coordinates, strokes not an array, drawing not an object, 13 strokes, 501 points, 12×500 oversized) all 400 `invalid_drawing`; `null` removes with body and timeSec intact; empty strokes stored as null; re-adding after removal works; no-drawing comment PATCH keeps null and accepts `drawing: null` as a no-op; range comment accepts and later drops a drawing with start/end unchanged; TEXT comment + drawing 400 `drawing_not_supported`, + `null` 200 no-op; share and editor comment lists carry the drawing and leak no token/hash; PATCH with another client token 404; resolved 409 `comment_resolved` and editor reopen restores editability; superseded V1 409 `version_locked`; version with the approved flag set (via psql — the approve UI is Step 5) 409, editable again after clearing; PATCH without body 400; response never contains `authorTokenHash`. Run against the final PATCH route (unchanged by the later UI iterations).
- Browser (Playwright, system Chrome; fresh project per run, deleted after; final state, 38 checks): card shows the drawing badge; Edit jumps to the comment's second, pauses, preloads 2/12 strokes into the toolbar and shows them in the overlay; overlay is pointer-events none until armed; seeking while editing opens no confirm, hides the overlay and shows "Back to 0:10"; the button seeks back, pauses and the 2 strokes re-appear; playback with an edit draft is not force-paused and the overlay stays hidden with the button available while away; armed overlay accepts a freehand stroke (3/12); Undo → 2/12; Clear → 0/12 with Undo/Clear disabled and the overlay unmounted; no Remove drawing button exists; redraw one stroke and save → badge stays, card click jumps to 10 s and overlays the saved stroke, pointer-events none; re-edit → Clear → save → badge gone, comment still listed, server state is `drawing: null` with timeSec and body intact, the other comment's drawing untouched; Clear + Cancel keeps the saved drawing server-side; TEXT comment edit shows no draw toolbar; 375px viewport keeps the toolbar inside the width.
- Intermediate script crashes during test development were wrong response-shape paths in the test scripts themselves (`deliverable`/`version` wrappers, empty `note` field), fixed in the scripts.
- `tsc --noEmit` and `next build` clean.

## Step 4 — drawing annotations on video comments (2026-12-07)

Done:

- Video comments can carry one drawing: 6-color fixed palette, up to 12 strokes per comment; each stroke is brush (rect / arrow / freehand) + color + a point list in percent coordinates (0–100) of the video frame. Stored as `Comment.drawing` (JSONB, nullable) in a new migration (init untouched). Optional on single-point and range comments alike; drawing on TEXT/HTML deliverables is rejected 400.
- Capture: with the comment box open, "Draw on frame" arms a transparent SVG positioned over the real video content area — computed as the contain-fit of videoWidth/videoHeight inside the player box — so letterbox bars (portrait video, max-height) are excluded and percent coordinates land on the frame, not the player. The overlay is `pointer-events: none` whenever drawing is not armed (native controls stay clickable); native video fullscreen hides the overlay and disarms drawing via `fullscreenchange`.
- Freehand thins while drawing: points closer than 0.5% to the previous one are not recorded. At commit the caps are enforced silently — a stroke over 500 points or a drawing JSON over 32 KB is decimated by dropping every other interior point (first/last always kept), never an error; the server still rejects over-limit data (normal interaction cannot reach that path). Rect/arrow are two-point drags, degenerate clicks are dropped; freehand needs 2+ points. Toolbar has Undo / Clear and an n/12 counter.
- Seek protection: with strokes in the draft, a seek (progress bar, timeline pin, keyboard) opens a confirm first — accept clears the draft and moves the comment time to the new moment, decline keeps both. Play with a draft pauses the video back instead of letting strokes float over moving frames.
- Display: clicking a comment (card or timeline pin) jumps to its second and overlays that comment's drawing; cards carry a small "drawing" badge on client and editor side. Saved-drawing overlays are always pointer-events: none.

Tested, passed:

- API matrix (node script): valid drawing 201 with exact round-trip; empty strokes stored as null; comment without drawing stays null; bad brush, bad color, rect with 1 or 3 points, single-point freehand, out-of-bounds and non-numeric coordinates, strokes not an array, 13 strokes, 501 points, oversized drawing (12×500 points) all 400; drawing on TEXT 400; range comment + drawing 201; PATCH (body-only) keeps the drawing; share and editor comment lists carry the drawing; no token or hash leak in responses. The first matrix run failed 14 cases — the script used malformed 21-char client tokens and omitted the required anchor.rect; fixed the script, not the app.
- Browser (Playwright, system Chrome; fresh project per run, deleted after): arm → freehand + frame + arrow render live; undo drops the last stroke; disarmed overlay computed pointer-events none; posted card shows the drawing badge; clicking the card seeks and re-overlays the strokes; seek-with-draft confirm: accept clears the draft and moves the comment time (0:05 → 0:20), decline keeps draft and time; cancel discards; fullscreen hides the armed overlay and disarms (button back to "Draw on frame"); the overlay box equals the contain-fit content rect within 2px; editor sidebar shows the badge and overlays the drawing on jump, pointer-events none.
- Portrait video (540×960, generated locally): overlay is narrower than the player box (bars excluded), a vertically drawn stroke keeps x constant at 50% in percent space, overlay stays centered on the frame.
- 375px viewport: overlay visible and drawable, toolbar wraps within the width, comment box stays on screen, post with drawing 201.
- `tsc --noEmit` and `next build` clean.

## Step 4 — video deliverable (2026-12-07)

Done:

- VIDEO deliverables accept `.mp4` up to 200 MB: the upload route pre-checks Content-Length (with 128 KB slack for multipart overhead) before buffering, sniffs the `ftyp` box (a renamed markdown file is rejected, extension alone is not trusted), then stores the bytes in the volume and parses the duration from the mvhd box at upload time (`lib/video-meta.ts`, pure buffer scanning, no external tools). Version rows carry `durationSec`. Uploads go through the same pick-file → note box flow as text/HTML. The 200 MB cap replaces the planned 500 MB: the multipart form is read into memory before being written to disk, and hand-rolling a streaming multipart parser for v1 was judged too risky (a boundary-parsing bug would silently corrupt uploads); PLAN.md's "直传 volume" wording was updated to this actual behavior.
- Only H.264 is accepted: the same parser walks moov → trak → mdia → hdlr (`vide` handler) → minf → stbl → stsd and reads the video track's sample entry format; anything but `avc1` — hvc1/hev1 (HEVC), no video track, no moov — is rejected with 400 and the editor sees "Please export as H.264 MP4." This keeps uploads playable in every client browser instead of relying on per-machine HEVC support. The first cut of this check read the sample entry's size field instead of its format 4cc (stsd payload offset +8 instead of +12) and rejected valid files; caught because the real h264 test material failed, fixed after dumping the box structure in node.
- File serving gained HTTP Range support for video on both the editor and share routes: 200 with `Accept-Ranges` when no range is requested, 206 with `Content-Range` for start-end, open-ended and suffix ranges, 416 when the range starts past the end. Multipart ranges beyond the first are not served (browsers do not send them for playback).
- Comment anchors for video are `{ timeSec, endTimeSec? }`: the share comment route validates the shape (finite numbers, ≥0, end strictly after start) and the bounds against the version's duration (≤ duration + 0.25 s slack, since duration comes from mvhd seconds). Element-style anchors are rejected for video, time anchors for text/HTML. The editor comment list carries the time fields.
- DeliverableViewer renders a video branch: native-controls `<video>` plus a comment timeline strip below it — single-point comments are dots, ranges are bars, resolved ones gray, the pending draft blue. Clicking a pin seeks and pauses; sidebar cards show the time label (`0:15` / `0:05–0:12`) instead of a text quote and jump the video on click. In comment mode, whenever the video is paused, a "Comment at m:ss" button opens the comment box; the box has an optional range-end input (accepts `m:ss` or seconds, must be after the start). Archived versions keep the read-only notice; the client empty-video hint explains the pause → comment flow.

Tested, passed:

- curl: `3-film-v1.mp4` (avc1) uploads 201 with durationSec 49 (matches ffprobe exactly); a copy with the video track's sample entry patched to `hvc1` is rejected 400 codec_unsupported (the first patch script hit the same wrong offset and was re-done at the correct one, confirmed by printing old → new bytes); junk bytes as `.mp4` → 400 not_mp4; markdown renamed `.mp4` → 400; a time anchor against the TEXT deliverable → 400 invalid_anchor; a 201 MB file → 413 before anything is buffered. Range matrix on the share file route: full GET 200 with Accept-Ranges, `bytes=0-1023` and a mid-file seek 206 with correct Content-Range, suffix `bytes=-500` 206, start beyond file size 416. Comment matrix: 15 s single and 5–12 s range 201; end < start, end = start, time beyond duration, negative time, element anchor, string time all 400.
- Browser (Playwright, system Chrome channel for h264; fresh project each run, deleted at the end): quick-add creates the video deliverable, v1 upload through the note box shows the parsed 49 s duration and the note above the player; v2 upload (11 MB) lands with its note; client archived v1 shows "Comments are closed" with no comment mode switch; on v2, pause at 15 s → "Comment at 0:15" → single-point comment, pause at 5 s + range end 0:12 → range comment; timeline pins render as dot and bar with time labels in the sidebar; clicking pins seeks and pauses at the right second both from the client page and from the editor sidebar; the version dropdown counts 2 open; 375px viewport keeps the comment box on screen and pins clickable. Two intermediate failures were in the test script itself (stale data from a previous run, wrong working directory), not in the app.

## Step 3 — script upload and deliverable tabs (2026-12-07)

Built in three rounds; two design changes came out of testing before anything was committed.

Done (final state):

- Deliverables are editor-created per project: name (unique per project, max 60 chars), format (TEXT / HTML / VIDEO, immutable after creation), order (position column, normalized 0..n-1 by the API), max 12 per project. Empty projects get a quick-setup panel (Outline / Storyboard / Final film presets plus a custom name & format form); tabs are added, renamed, reordered and deleted through a per-tab menu with confirmation on delete.
- Upload: POST /api/projects/:id/deliverables/:deliverableId/versions, rules per format (TEXT: .md/.markdown, max 2 MB; HTML: .html only, max 25 MB, must contain `<html` or `<!doctype html`; VIDEO: 400 until Step 4), optional note up to 500 chars, multiline. Version numbers continue per deliverable; superseded versions reject client writes with 409.
- External-link three-tier check at upload (lib/link-check.ts, local scanning only, no fetches): external or relative src/srcset/poster on img/source/video/audio/track, external script[src], external stylesheet links and @import are blocking — upload rejected with 422 and the sorted URL list; font links (font-CDN stylesheets, @font-face, rel=preload as=font) only warn and are returned in the 201 body; plain `<a>` and preconnect/canonical are ignored; data: URIs pass everywhere.
- File responses carry the strict CSP from decision 12 (`sandbox allow-scripts; default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; script-src 'unsafe-inline' data:`) plus noindex — for converted text deliverables and uploaded HTML alike (HTML served as-is with the overlay injected).
- Upload note (decision 17): the editor picks a file, writes the optional note in a box, confirms; the note renders above the content for editor and client, pre-wrapped.
- Editor tabs: version dropdown per deliverable ("v2 · latest", "v1 · 2 open"), note line above the content, comments sidebar with Mark resolved / Reopen working on archived versions. Client tabs mirror the editor's order; empty tabs show "Nothing here yet"; archived versions show "This is an older version (vN). Comments are closed." with the comment toggle removed and no edit/delete on comments; pins and jump-to-anchor work on any version.

Changed during testing:

1. First round kept the Step 2b page structure: each deliverable showed only its latest version, so after uploading a new version the old one disappeared from view — testing read this as "the new upload overwrote the old one". Fix: each deliverable got a version dropdown defaulting to the latest version; older versions stay viewable with their own content and comments, client writes on them are refused with an explanation, and the editor can still mark old comments resolved. (Version viewing pulled forward from PLAN Step 5.)
2. Second round used three fixed tabs (Outline / Script / Video, one each). Testing showed the fixed set does not match the real production flow: some projects need intermediate check-ins between outline and final film — scene test clips, scene images, character turnarounds — and the set differs per project. Deliverables became editor-created (name + format + order), each a tab with its own versions, comments and Approve; every upload gained the client-facing note; deletion cascades versions, comments and files; format is immutable after creation; PLAN.md and SYSTEM_DESIGN.md updated to the deliverable model (decisions 16–17).

Tested, passed:

- curl matrix: 12 deliverables ok, 13th 400; duplicate name 409 within the same project; rename 200; move up/down swaps a pair and renormalizes positions; format change 400; note upload 201 with the multiline note visible in the share payload; 501-char note 400; .html into a TEXT deliverable 400; external-image + external-stylesheet HTML rejected 422 with the URL list (plain anchor links not listed); font-only HTML 201 with the Google Fonts URL as a warning; deleting a deliverable with one version removes its file from the volume; empty deliverables expose `latestVersionId: null` so the client can render the empty tab.
- Browser run (Playwright): quick-setup presets create Outline and Storyboard, custom VIDEO tab through the add form, rename and reorder through the tab menu, duplicate-name error surfaced in the UI, storyboard uploaded through the note box with a two-line note shown to the client, empty client tab "Nothing here yet", V2 upload with a new note, dropdown back to V1 shows the old note and old comments, editor resolves a comment on the archived V1 and the client sees it gray without edit/delete and with the pins intact, tab deleted via menu, 375px viewport keeps the comment form usable.
- Direct file URL: bare document with no outer UI; localStorage access throws SecurityError (opaque origin).

## Step 2b — outline upload, client page, database comments (2026-12-07)

Done:

- Markdown → HTML conversion happens at serve time with a small in-house converter (`lib/markdown.ts`, no dependency): ATX headings, lists with nesting, fenced code, blockquotes, bold/italic/strike, inline code, links and images; raw HTML in the upload is escaped, not executed as markup. The converted document gets a viewport meta and mobile-friendly styles, then the Step 1 overlay is injected and the response carries `Content-Security-Policy: sandbox allow-scripts`, `no-store`, `nosniff` and `X-Robots-Tag: noindex`.
- Upload: `POST /api/projects/:id/deliverables/outline/versions` (editor session) accepts multipart `.md`/`.markdown` up to 2 MB, rejects other extensions and empty files; stores the original file in the files volume via the storage module and inserts Deliverable (on first upload) + Version rows in a transaction, with version number = previous + 1. Script and video kinds answer 400 until their steps.
- File serving: editor `GET /api/versions/:id/file` and client `GET /api/share/:token/versions/:versionId/file` share one serving path (`lib/version-file.ts`); a wrong share token or a version from another project is 404.
- Client page at `/s/:token` (no login): shows the latest outline version in the sandboxed viewer, comment mode toggle, click-to-comment form with name + browser token (32 random bytes in localStorage, sent as `x-roughcut-token`, stored server-side only as sha-256). Clients can edit and delete their own unresolved comments; resolved comments render gray with no actions.
- Editor project page at `/projects/:id` (linked from the workspace): upload panel when empty, viewer with pins, sidebar of the latest version's comments with jump-to-anchor and Mark resolved / Reopen.
- Comments now live in the database; the spike's in-memory API moved to `/api/spike/comments` and the spike page points there.
- Client comment writes validate anchor shape server-side and answer 409 when the version is approved or superseded by a newer version (an immediate side effect of uploading V2).

Tested, passed:

- API matrix via curl: wrong password 401, unauthenticated upload/resolve 401, upload 201 (v1, then v2), bad extension and empty file 400, comment post 201, post with out-of-bounds anchor or missing token 400, edit with someone else's token 404, editor resolve 200 and client GET then shows the comment resolved, edit/delete after resolve 409, editor reopen restores editability, delete own unresolved 204, comment on superseded V1 409, token reset kills the old link 404.
- Browser run (Playwright, repeated end to end): editor sees the converted outline, upload button creates the next version and the badge updates; client opens the link, toggles comment mode, clicks a paragraph, posts, edits and deletes their own comment, pin renders and jump works; editor resolves and the client side turns gray with no edit/delete; resetting the link kills the old URL; 375px viewport keeps the comment form inside the viewport.
- Restart of the app container: versions, comments and the two files in the volume survive.
- Log leak check: password, editor token and client token never appear in container logs.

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
