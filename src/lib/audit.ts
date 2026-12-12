import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

interface AuditInput {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  oldData?: unknown;
  newData?: unknown;
  ipAddress?: string | null;
}

export async function logAudit(
  input: AuditInput,
  tx?: Prisma.TransactionClient
): Promise<void> {
  const client = tx ?? prisma;
  await client.auditLog.create({
    data: {
      userId: input.userId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      summary: input.summary,
      oldData: input.oldData ? (input.oldData as Prisma.InputJsonValue) : undefined,
      newData: input.newData ? (input.newData as Prisma.InputJsonValue) : undefined,
      ipAddress: input.ipAddress ?? null,
    },
  });
}
