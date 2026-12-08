import { randomBytes } from "node:crypto";
import { Prisma, type Format } from "@prisma/client";
import { prisma } from "@/lib/db";

export const PROJECT_INCLUDE = {
  deliverables: {
    orderBy: { position: "asc" as const },
    include: {
      versions: {
        orderBy: { number: "asc" as const },
        include: {
          _count: { select: { comments: { where: { resolvedAt: null } } } },
        },
      },
    },
  },
} satisfies Prisma.ProjectInclude;

export type ProjectWithDeliverables = Prisma.ProjectGetPayload<{
  include: typeof PROJECT_INCLUDE;
}>;

export type ShapedProject = ReturnType<typeof shapeProject>;
export const FORMATS: Format[] = ["TEXT", "HTML", "VIDEO"];
export const MAX_DELIVERABLES = 12;

export function shapeProject(project: ProjectWithDeliverables) {
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt.toISOString(),
    shareToken: project.shareToken,
    deliverables: project.deliverables.map((d) => ({
      id: d.id,
      name: d.name,
      format: d.format,
      position: d.position,
      versions: d.versions.map((v) => ({
        id: v.id,
        number: v.number,
        note: v.note,
        approvedAt: v.approvedAt ? v.approvedAt.toISOString() : null,
        approvedByName: v.approvedByName,
        durationSec: v.durationSec,
        unresolved: v._count.comments,
      })),
      unresolved: d.versions.reduce((n, v) => n + v._count.comments, 0),
    })),
  };
}

export function shapeSharePayload(project: ProjectWithDeliverables) {
  return {
    project: { name: project.name },
    deliverables: project.deliverables.map((d) => {
      const versions = d.versions.map((v) => ({
        id: v.id,
        number: v.number,
        note: v.note,
        approvedAt: v.approvedAt ? v.approvedAt.toISOString() : null,
        approvedByName: v.approvedByName,
        durationSec: v.durationSec,
        unresolved: v._count.comments,
        createdAt: v.createdAt.toISOString(),
      }));
      return {
        id: d.id,
        name: d.name,
        format: d.format,
        position: d.position,
        versions,
        latestVersionId: versions.length ? versions[versions.length - 1].id : null,
        unresolved: d.versions.reduce((n, v) => n + v._count.comments, 0),
      };
    }),
  };
}

export function newShareToken(): string {
  return randomBytes(32).toString("base64url");
}

export function shareUrl(token: string): string | undefined {
  const base = process.env.APP_URL?.trim().replace(/\/+$/, "");
  return base ? `${base}/s/${token}` : undefined;
}

export function validateName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 120 ? trimmed : null;
}

export function validateDeliverableName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 60 ? trimmed : null;
}

export function validateFormat(format: unknown): Format | null {
  return typeof format === "string" && (FORMATS as string[]).includes(format)
    ? (format as Format)
    : null;
}

export function validateNote(note: unknown): string | null {
  if (note === undefined || note === null) return null;
  if (typeof note !== "string") return null;
  const trimmed = note.replace(/\r\n?/g, "\n").trim();
  return trimmed.length >= 1 && trimmed.length <= 500 ? trimmed : null;
}

export async function findProject(id: string): Promise<ProjectWithDeliverables | null> {
  return prisma.project.findUnique({ where: { id }, include: PROJECT_INCLUDE });
}

export async function normalizePositions(projectId: string, tx?: Prisma.TransactionClient): Promise<void> {
  const client = tx ?? prisma;
  const deliverables = await client.deliverable.findMany({
    where: { projectId },
    orderBy: { position: "asc" },
    select: { id: true },
  });
  await Promise.all(
    deliverables.map((d, index) =>
      client.deliverable.update({ where: { id: d.id }, data: { position: index } })
    )
  );
}
