import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const DB_FREE_LIMIT_BYTES = 500 * 1024 * 1024; // 500 MB Supabase Free DB
const STORAGE_FREE_LIMIT_BYTES = 1024 * 1024 * 1024; // 1 GB Supabase Free Storage

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if ("error" in auth) return auth.error;

  const [dbSizeRow, fileAgg, backupAgg] = await Promise.all([
    prisma
      .$queryRaw<{ bytes: bigint | number }[]>`SELECT pg_database_size(current_database()) AS bytes`
      .catch(() => [{ bytes: 0 }]),
    prisma.fileAttachment.aggregate({ _sum: { sizeBytes: true }, _count: true }),
    prisma.backupRecord.aggregate({ _sum: { sizeBytes: true }, _count: true }),
  ]);

  const dbUsedBytes = Number(dbSizeRow?.[0]?.bytes ?? 0);
  const filesUsedBytes = Number(fileAgg._sum.sizeBytes ?? 0);
  const backupsUsedBytes = Number(backupAgg._sum.sizeBytes ?? 0);
  const storageUsedBytes = filesUsedBytes + backupsUsedBytes;

  const dbPercent = Math.min(100, Math.round((dbUsedBytes / DB_FREE_LIMIT_BYTES) * 100));
  const storagePercent = Math.min(
    100,
    Math.round((storageUsedBytes / STORAGE_FREE_LIMIT_BYTES) * 100)
  );

  const warnings: string[] = [];
  if (dbPercent >= 80) {
    warnings.push(
      `PostgreSQL database is at ${dbPercent}% of the 500 MB Supabase Free limit. Archive or export old logs.`
    );
  }
  if (storagePercent >= 80) {
    warnings.push(
      `File & backup storage is at ${storagePercent}% of the 1 GB Supabase Free limit. Download and clean old backups.`
    );
  }

  return NextResponse.json({
    dbUsedBytes,
    dbLimitBytes: DB_FREE_LIMIT_BYTES,
    dbPercent,
    storageUsedBytes,
    storageLimitBytes: STORAGE_FREE_LIMIT_BYTES,
    storagePercent,
    fileCount: fileAgg._count,
    backupCount: backupAgg._count,
    warnings,
  });
}
