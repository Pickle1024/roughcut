import { mkdir } from "node:fs/promises";
import path from "node:path";

const root = process.env.FILES_DIR ?? path.join(process.cwd(), "files");

export async function ensureFilesDir(): Promise<string> {
  await mkdir(root, { recursive: true });
  return root;
}

export function projectDir(projectId: string): string {
  return path.join(root, projectId);
}
