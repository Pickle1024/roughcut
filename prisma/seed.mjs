// Seed a demo project ("Fernhill Coffee launch") through the running app's API,
// so rows and stored files are exactly what the app itself would produce.
//
//   node prisma/seed.mjs                       (workspace stack on :3000)
//   BASE=http://localhost:3001 node prisma/seed.mjs
//
// Idempotent: skips when a project with the same name already exists.
// The selection anchors below were calibrated against the real viewer
// (prisma/seed-assets was rendered by the app; the values are what the
// overlay's own snapshot logic produced for those passages). If you change
// the seed assets, recalibrate before touching these numbers.

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ASSETS = join(HERE, "seed-assets");

const BASE = (process.env.BASE ?? "http://localhost:3000").replace(/\/+$/, "");
const PROJECT_NAME = "Fernhill Coffee launch";
const AUTHOR_NAME = "Maya";
// A fixed 43-char client token standing in for Maya's browser, so every seed
// comment shares one author identity (she could edit or delete her own).
const MAYA_TOKEN = "EulqoAnMlXEIZse5uqXWr2-ASrkbc6A2vMIGwltk4KM";

function editorPassword() {
  if (process.env.EDITOR_PASSWORD) return process.env.EDITOR_PASSWORD;
  const envPath = join(HERE, "..", ".env");
  if (existsSync(envPath)) {
    const line = readFileSync(envPath, "utf8")
      .split("\n")
      .find((l) => l.startsWith("EDITOR_PASSWORD="));
    if (line) return line.slice("EDITOR_PASSWORD=".length).trim();
  }
  return null;
}

async function main() {
  const password = editorPassword();
  if (!password) {
    console.error("EDITOR_PASSWORD not set (env or .env)");
    process.exit(1);
  }

  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (loginRes.status !== 204) {
    console.error(`login failed: ${loginRes.status}`);
    process.exit(1);
  }
  const cookie = loginRes.headers.getSetCookie()[0].split(";")[0];

  const api = async (method, path, { json, form, token } = {}) => {
    const headers = { cookie };
    if (token) headers["x-roughcut-token"] = token;
    let body;
    if (json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(json);
    } else if (form) body = form;
    const res = await fetch(BASE + path, { method, headers, body });
    let data = null;
    try {
      data = await res.json();
    } catch {}
    return { status: res.status, data };
  };

  const projects = ((await api("GET", "/api/projects")).data ?? {}).projects ?? [];
  if (projects.some((p) => p.name === PROJECT_NAME)) {
    console.log(`already seeded: "${PROJECT_NAME}" exists, nothing to do`);
    return;
  }

  const proj = (await api("POST", "/api/projects", { json: { name: PROJECT_NAME } })).data;
  // A failed run must not leave a half-seeded project behind — it would trip
  // the "already seeded" check on the next attempt.
  try {
    await seedProject(api, proj);
  } catch (e) {
    await api("DELETE", `/api/projects/${proj.id}`).catch(() => {});
    throw e;
  }
}

async function seedProject(api, proj) {
  const mkDeliverable = async (name, format) =>
    (
      await api("POST", `/api/projects/${proj.id}/deliverables`, { json: { name, format } })
    ).data.deliverable;
  const outline = await mkDeliverable("Outline", "TEXT");
  const storyboard = await mkDeliverable("Storyboard", "HTML");
  const film = await mkDeliverable("Film", "VIDEO");

  const upload = async (deliverable, fileName) => {
    const f = new FormData();
    f.append(
      "file",
      new Blob([readFileSync(join(ASSETS, fileName))], { type: "application/octet-stream" }),
      fileName,
    );
    const r = await api(
      "POST",
      `/api/projects/${proj.id}/deliverables/${deliverable.id}/versions`,
      { form: f },
    );
    if (r.status !== 201) throw new Error(`upload ${fileName}: ${r.status} ${JSON.stringify(r.data)}`);
    return r.data.version;
  };
  const outlineV1 = await upload(outline, "1-outline-v1.md");
  await upload(storyboard, "2-storyboard-v1.html");
  await upload(film, "3-film-v1.mp4");

  const post = (versionId, json) =>
    api("POST", `/api/share/${proj.shareToken}/versions/${versionId}/comments`, {
      json: { ...json, authorName: AUTHOR_NAME },
      token: MAYA_TOKEN,
    });
  const resolve = async (commentId) => {
    const r = await api("PATCH", `/api/comments/${commentId}`, { json: { resolved: true } });
    if (r.status !== 200) throw new Error(`resolve ${commentId}: ${r.status}`);
  };
  const mustPost = async (versionId, json, what) => {
    const r = await post(versionId, json);
    if (r.status !== 201) throw new Error(`comment ${what}: ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
  };

  // --- Outline V1: three comments, all resolved -----------------------------
  await resolve(
    (
      await mustPost(
        outlineV1.id,
        { body: "Looks good overall. Can we keep it under 15 seconds?" },
        "outline v1 general",
      )
    ).id,
  );
  await resolve(
    (
      await mustPost(
        outlineV1.id,
        {
          body: "No price in the film, please. It changes too often.",
          anchor: {
            selection: {
              startPath: "ul:nth-of-type(4) > li:nth-of-type(1)",
              startOffset: 0,
              endPath: "ul:nth-of-type(4) > li:nth-of-type(1)",
              endOffset: 36,
              text: "Should we show the price in the film",
            },
            text: "Should we show the price in the film",
          },
        },
        "outline v1 price selection",
      )
    ).id,
  );
  await resolve(
    (
      await mustPost(
        outlineV1.id,
        {
          body: "Let's do 12, three shots of 4 seconds.",
          anchor: {
            selection: {
              startPath: "ul:nth-of-type(3) > li:nth-of-type(1)",
              startOffset: 0,
              endPath: "ul:nth-of-type(3) > li:nth-of-type(1)",
              endOffset: 16,
              text: "About 15 seconds",
            },
            text: "About 15 seconds",
          },
        },
        "outline v1 duration selection",
      )
    ).id,
  );

  // --- Outline V2: approved by Maya, no comments ----------------------------
  // (uploaded only after the V1 comments: once a newer version exists, the
  // older one is archived and can no longer receive comments)
  const outlineV2 = await upload(outline, "1-outline-v2.md");
  const approved = await api(
    "POST",
    `/api/share/${proj.shareToken}/versions/${outlineV2.id}/approve`,
    { json: { authorName: AUTHOR_NAME }, token: MAYA_TOKEN },
  );
  if (approved.status !== 200) throw new Error(`approve outline v2: ${approved.status}`);

  // --- Storyboard V1: four comments, one resolved ---------------------------
  const sbVersion = (await api("GET", `/api/projects/${proj.id}`)).data.project.deliverables.find(
    (d) => d.name === "Storyboard",
  ).versions[0];
  await mustPost(
    sbVersion.id,
    {
      body: "Love this. Can the light be a touch warmer?",
      anchor: {
        selection: {
          startPath: "main:nth-of-type(1) > section:nth-of-type(1) > div:nth-of-type(1) > dl:nth-of-type(1) > dd:nth-of-type(1)",
          startOffset: 34,
          endPath: "main:nth-of-type(1) > section:nth-of-type(1) > div:nth-of-type(1) > dl:nth-of-type(1) > dd:nth-of-type(1)",
          endOffset: 58,
          text: "her first cup of the day",
        },
        text: "her first cup of the day",
      },
    },
    "storyboard warm light selection",
  );

  await mustPost(
    sbVersion.id,
    {
      body: "Can the box be bigger in frame? It needs to read on a phone.",
      anchor: {
        path: "main:nth-of-type(1) > section:nth-of-type(2) > figure:nth-of-type(1) > img:nth-of-type(1)",
        text: "",
        // the kraft box in the shot-2 image (centroid of the warm region)
        xPct: 39,
        yPct: 35,
        rect: { left: 62, top: 742.25, width: 457.77, height: 257.48 },
      },
    },
    "storyboard box image comment",
  );
  await resolve(
    (
      await mustPost(
        sbVersion.id,
        {
          body: "Good, this matches the pricing page.",
          anchor: {
            selection: {
              startPath: "main:nth-of-type(1) > section:nth-of-type(2) > div:nth-of-type(1) > dl:nth-of-type(1) > dd:nth-of-type(2)",
              startOffset: 26,
              endPath: "main:nth-of-type(1) > section:nth-of-type(2) > div:nth-of-type(1) > dl:nth-of-type(1) > dd:nth-of-type(2)",
              endOffset: 41,
              text: "every two weeks",
            },
            text: "every two weeks",
          },
        },
        "storyboard pricing selection",
      )
    ).id,
  );
  await mustPost(
    sbVersion.id,
    { body: "Shot 3 feels a little empty. Maybe add the website address." },
    "storyboard general",
  );

  // --- Film V1: four comments, one with a drawing ---------------------------
  const filmVersion = (await api("GET", `/api/projects/${proj.id}`)).data.project.deliverables.find(
    (d) => d.name === "Film",
  ).versions[0];
  await mustPost(
    filmVersion.id,
    { body: "Love this moment. Hold it a beat longer.", anchor: { timeSec: 2 } },
    "film hold moment comment",
  );
  await mustPost(
    filmVersion.id,
    {
      body: "The cut into the laugh feels abrupt. Can we soften it?",
      anchor: { timeSec: 4, endTimeSec: 6 },
    },
    "film cut range comment",
  );
  await mustPost(
    filmVersion.id,
    {
      body: "Can the box be the hero here? Push in a little.",
      anchor: { timeSec: 9 },
      // A red frame around the kraft box and the two bags of beans on the
      // right of the end card (they span x 65-95% / y 35-86% of the frame).
      drawing: {
        strokes: [{ brush: "rect", color: "#ff3b30", points: [{ x: 64, y: 30 }, { x: 97, y: 88 }] }],
      },
    },
    "film box hero comment",
  );
  await mustPost(
    filmVersion.id,
    { body: "Music isn't in yet. Can we hear a temp track in V2?" },
    "film temp track comment",
  );

  console.log(`seeded "${PROJECT_NAME}"`);
  const publicBase = (process.env.APP_URL?.trim().replace(/\/+$/, "")) || BASE;
  console.log(`editor: ${publicBase}/projects/${proj.id}`);
  console.log(`share:  ${publicBase}/s/${proj.shareToken}`);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
