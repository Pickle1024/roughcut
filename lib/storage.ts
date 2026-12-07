import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

const root = process.env.FILES_DIR ?? path.join(process.cwd(), "files");

export async function ensureFilesDir(): Promise<string> {
  await mkdir(root, { recursive: true });
  return root;
}

export function projectDir(projectId: string): string {
  return path.join(root, projectId);
}

export async function deleteProjectDir(projectId: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]+$/.test(projectId)) throw new Error("bad project id");
  await rm(path.join(root, projectId), { recursive: true, force: true });
}
