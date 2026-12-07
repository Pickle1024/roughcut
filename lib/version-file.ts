import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { readVersionFile, readVersionFileRange, statVersionFile } from "@/lib/storage";
import { markdownToHtmlDocument } from "@/lib/markdown";
import { FILE_RESPONSE_HEADERS, injectOverlay } from "@/lib/overlay";

export type VersionWithContext = Awaited<ReturnType<typeof loadVersion>>;

async function loadVersion(id: string) {
  return prisma.version.findUnique({
    where: { id },
    include: { deliverable: { include: { project: true } } },
  });
}

export async function findVersionWithProject(id: string) {
  return loadVersion(id);
}

export function versionFileTitle(fileName: string): string {
  return fileName.replace(/\.[A-Za-z0-9]+$/, "").slice(0, 200) || fileName;
}

type ByteRange = { start: number; end: number };

function parseRangeHeader(header: string | null, size: number): ByteRange[] | "invalid" | null {
  if (!header) return null;
  const match = /^bytes=(.+)$/i.exec(header.trim());
  if (!match) return null;
  const ranges: ByteRange[] = [];
  for (const part of match[1].split(",")) {
    const spec = part.trim();
    let m = /^(\d*)-(\d*)$/.exec(spec);
    if (!m || (m[1] === "" && m[2] === "")) return "invalid";
    let start: number;
    let end: number;
    if (m[1] === "") {
      const suffix = Number(m[2]);
      if (!Number.isInteger(suffix) || suffix <= 0) return "invalid";
      start = Math.max(size - suffix, 0);
      end = size - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === "" ? size - 1 : Number(m[2]);
      if (!Number.isInteger(start) || !Number.isInteger(end)) return "invalid";
      if (end >= size) end = size - 1;
    }
    if (start >= size || start > end) return "invalid";
    ranges.push({ start, end });
    if (ranges.length > 4) return "invalid";
  }
  return ranges.length > 0 ? ranges : "invalid";
}

export async function serveVersionFile(
  version: NonNullable<VersionWithContext>,
  rangeHeader: string | null
): Promise<Response> {
  if (version.deliverable.format === "VIDEO") {
    let size: number;
    try {
      size = await statVersionFile(version.filePath);
    } catch {
      apiLog("/api/versions/:id/file", "GET", 404, "file missing in volume");
      return new Response("file not found", { status: 404 });
    }
    const parsed = parseRangeHeader(rangeHeader, size);
    if (parsed === "invalid") {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }
    const base = {
      ...FILE_RESPONSE_HEADERS,
      "Content-Type": "video/mp4",
      "Accept-Ranges": "bytes",
    };
    if (parsed) {
      const { start, end } = parsed[0];
      return new Response(readVersionFileRange(version.filePath, start, end), {
        status: 206,
        headers: {
          ...base,
          "Content-Length": String(end - start + 1),
          "Content-Range": `bytes ${start}-${end}/${size}`,
        },
      });
    }
    return new Response(readVersionFileRange(version.filePath, 0, size - 1), {
      status: 200,
      headers: { ...base, "Content-Length": String(size) },
    });
  }
  let content: string;
  try {
    content = (await readVersionFile(version.filePath)).toString("utf8");
  } catch {
    apiLog("/api/versions/:id/file", "GET", 404, "file missing in volume");
    return new Response("file not found", { status: 404 });
  }
  if (version.deliverable.format === "TEXT") {
    const html = injectOverlay(
      markdownToHtmlDocument(content, versionFileTitle(version.fileName))
    );
    return new Response(html, {
      headers: { ...FILE_RESPONSE_HEADERS, "Content-Type": "text/html; charset=utf-8" },
    });
  }
  if (version.deliverable.format === "HTML") {
    return new Response(injectOverlay(content), {
      headers: { ...FILE_RESPONSE_HEADERS, "Content-Type": "text/html; charset=utf-8" },
    });
  }
  return new Response("not available yet", { status: 404 });
}
