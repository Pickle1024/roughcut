import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Readable } from "node:stream";

const root = process.env.FILES_DIR ?? path.join(process.cwd(), "files");

export async function ensureFilesDir(): Promise<string> {
  await mkdir(root, { recursive: true });
  return root;
}

export function projectDir(projectId: string): string {
  return path.join(root, projectId);
}

const PROJECT_ID_RE = /^[A-Za-z0-9_-]+$/;
const FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export async function writeVersionFile(
  projectId: string,
  extension: string,
  data: Buffer
): Promise<string> {
  if (!PROJECT_ID_RE.test(projectId)) throw new Error("bad project id");
  if (!/^\.[A-Za-z0-9]+$/.test(extension)) throw new Error("bad extension");
  await ensureFilesDir();
  await mkdir(projectDir(projectId), { recursive: true });
  const fileName = `${randomUUID()}${extension}`;
  await writeFile(path.join(root, projectId, fileName), data);
  return `${projectId}/${fileName}`;
}

export async function readVersionFile(relativePath: string): Promise<Buffer> {
  const [dir, fileName] = relativePath.split("/");
  if (!dir || !fileName || !PROJECT_ID_RE.test(dir) || !FILE_NAME_RE.test(fileName)) {
    throw new Error("bad file path");
  }
  return readFile(path.join(root, dir, fileName));
}

export async function deleteVersionFile(relativePath: string): Promise<void> {
  const [dir, fileName] = relativePath.split("/");
  if (!dir || !fileName || !PROJECT_ID_RE.test(dir) || !FILE_NAME_RE.test(fileName)) {
    throw new Error("bad file path");
  }
  await rm(path.join(root, dir, fileName), { force: true });
}

function resolveVersionPath(relativePath: string): string {
  const [dir, fileName] = relativePath.split("/");
  if (!dir || !fileName || !PROJECT_ID_RE.test(dir) || !FILE_NAME_RE.test(fileName)) {
    throw new Error("bad file path");
  }
  return path.join(root, dir, fileName);
}

export async function statVersionFile(relativePath: string): Promise<number> {
  const info = await stat(resolveVersionPath(relativePath));
  if (!info.isFile()) throw new Error("bad file path");
  return info.size;
}

export function readVersionFileRange(
  relativePath: string,
  start: number,
  end: number
): ReadableStream<Uint8Array> {
  const stream = createReadStream(resolveVersionPath(relativePath), { start, end });
  return Readable.toWeb(stream) as ReadableStream<Uint8Array>;
}

export async function deleteVersionFiles(relativePaths: string[]): Promise<void> {
  await Promise.all(
    relativePaths.map((relativePath) => {
      const [dir, fileName] = relativePath.split("/");
      if (!dir || !fileName || !PROJECT_ID_RE.test(dir) || !FILE_NAME_RE.test(fileName)) {
        return Promise.resolve();
      }
      return rm(path.join(root, dir, fileName), { force: true }).catch(() => {});
    })
  );
}

export async function deleteProjectDir(projectId: string): Promise<void> {
  if (!PROJECT_ID_RE.test(projectId)) throw new Error("bad project id");
  await rm(path.join(root, projectId), { recursive: true, force: true });
}

export function sanitizeOriginalName(name: string): string {
  const base = path.basename(name).replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "");
  return base.slice(0, 200) || "upload.md";
}
