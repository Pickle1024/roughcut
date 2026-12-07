import { PrismaClient } from "@prisma/client";

const g = globalThis as typeof globalThis & { __prisma?: PrismaClient };

export const prisma = g.__prisma ?? new PrismaClient();
g.__prisma = prisma;
