import { prisma } from "@/lib/db";
import { apiLog } from "@/lib/log";
import { readVersionFile } from "@/lib/storage";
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

export async function serveVersionFile(version: NonNullable<VersionWithContext>): Promise<Response> {
  if (version.deliverable.kind === "OUTLINE") {
    let markdown: string;
    try {
      markdown = (await readVersionFile(version.filePath)).toString("utf8");
    } catch {
      apiLog("/api/versions/:id/file", "GET", 404, "file missing in volume");
      return new Response("file not found", { status: 404 });
    }
    const html = injectOverlay(markdownToHtmlDocument(markdown, versionFileTitle(version.fileName)));
    return new Response(html, {
      headers: { ...FILE_RESPONSE_HEADERS, "Content-Type": "text/html; charset=utf-8" },
    });
  }
  return new Response("not available yet", { status: 404 });
}
