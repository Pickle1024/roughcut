# Seed assets

Sample files for the demo project. Fernhill Coffee and Fernhill Club are fictional and were made for this demo.

- `1-outline-v1.md`, `1-outline-v2.md`: outline, two versions
- `2-storyboard-v1.html`: storyboard with three shots. Self-contained, images are inline
- `3-film-v1.mp4`: 12-second H.264 film, 640x360, three illustrated shots with no audio
- `seed-comments.md`: the client comments the seed should create

All of these were made by the project author and can be used under the repository's license.

## Running the seed

The seed runs inside the app container (no local Node needed), with the stack up:

```
docker compose exec app node prisma/seed.mjs
```

It logs in with `EDITOR_PASSWORD` (from the compose environment), creates the demo project through the app's own API, and prints the editor and share URLs. Re-running is safe: it skips when the project already exists, and a failed run cleans up after itself. The selection anchors in `prisma/seed.mjs` were calibrated against the rendered assets — if you change the asset files, recalibrate those constants.
