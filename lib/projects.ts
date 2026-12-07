import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export const PROJECT_INCLUDE = {
  deliverables: {
    include: {
      versions: {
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

export function shapeProject(project: ProjectWithDeliverables) {
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt.toISOString(),
    shareToken: project.shareToken,
    deliverables: project.deliverables.map((d) => ({
      kind: d.kind,
      versions: d.versions.map((v) => ({
        id: v.id,
        number: v.number,
        approvedAt: v.approvedAt ? v.approvedAt.toISOString() : null,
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
      const versions = [...d.versions]
        .sort((a, b) => a.number - b.number)
        .map((v) => ({
          id: v.id,
          number: v.number,
          approvedAt: v.approvedAt ? v.approvedAt.toISOString() : null,
          createdAt: v.createdAt.toISOString(),
        }));
      return {
        kind: d.kind,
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

export function shareUrl(origin: string, token: string): string {
  return `${origin}/s/${token}`;
}

export function validateName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 120 ? trimmed : null;
}

export async function findProject(id: string): Promise<ProjectWithDeliverables | null> {
  return prisma.project.findUnique({ where: { id }, include: PROJECT_INCLUDE });
}
