import { NextRequest, NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import {
  BackupPayload,
  buildBackupJsonSnapshot,
  createDatabaseBackup,
  readBackupFileBuffer,
  restoreDatabaseFromBackupPayload,
} from "@/lib/backup";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  // Support free scheduled GitHub Actions backup trigger with CRON_SECRET
  if (
    url.searchParams.get("scheduled") === "1" &&
    cronSecret &&
    authHeader === `Bearer ${cronSecret}`
  ) {
    const { record } = await createDatabaseBackup(
      "AUTO",
      null,
      "Scheduled daily cloud backup"
    );
    return NextResponse.json({ backup: record });
  }

  const auth = await requireApiAuth(req, "manageBackups");
  if ("error" in auth) return auth.error;

  if (url.searchParams.get("downloadDirect") === "1") {
    const { jsonContent } = await buildBackupJsonSnapshot();
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(jsonContent, {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="siddhi-vinayak-erp-backup-${stamp}.json"`,
      },
    });
  }

  const downloadId = url.searchParams.get("downloadId");
  if (downloadId) {
    const rec = await prisma.backupRecord.findUnique({ where: { id: downloadId } });
    if (!rec) return NextResponse.json({ error: "Backup not found" }, { status: 404 });

    const data = await readBackupFileBuffer(rec.fileName);
    if (!data) {
      return NextResponse.json({ error: "Backup file missing in storage" }, { status: 404 });
    }
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${rec.fileName}"`,
      },
    });
  }

  const backups = await prisma.backupRecord.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return NextResponse.json({ backups });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageBackups");
  if ("error" in auth) return auth.error;

  if (auth.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Only Administrator can manage backups." }, { status: 403 });
  }

  const ipAddress = await getClientIp(req);
  const contentType = req.headers.get("content-type") || "";

  // Restore from uploaded JSON backup file
  if (contentType.includes("multipart/form-data")) {
    try {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Backup JSON file required." }, { status: 400 });
      }
      const text = await file.text();
      const payload = JSON.parse(text) as BackupPayload;
      await restoreDatabaseFromBackupPayload(payload);

      await logAudit({
        userId: auth.user.id,
        action: "RESTORE_BACKUP",
        entityType: "BackupRecord",
        summary: `Restored database from backup file ${file.name}`,
        ipAddress,
      });

      return NextResponse.json({ success: true, message: "Database restored successfully." });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to restore backup" },
        { status: 400 }
      );
    }
  }

  const body = await req.json().catch(() => ({}));

  if (body.action === "RESTORE_BY_ID" && body.backupId) {
    try {
      const rec = await prisma.backupRecord.findUnique({ where: { id: body.backupId } });
      if (!rec) return NextResponse.json({ error: "Backup record not found" }, { status: 404 });

      const buf = await readBackupFileBuffer(rec.fileName);
      if (!buf) {
        return NextResponse.json({ error: "Backup file missing in storage" }, { status: 404 });
      }
      const payload = JSON.parse(buf.toString("utf8")) as BackupPayload;
      await restoreDatabaseFromBackupPayload(payload);

      await logAudit({
        userId: auth.user.id,
        action: "RESTORE_BACKUP",
        entityType: "BackupRecord",
        entityId: rec.id,
        summary: `Restored database from saved backup ${rec.fileName}`,
        ipAddress,
      });

      return NextResponse.json({ success: true, message: "Database restored successfully." });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Restore failed" },
        { status: 400 }
      );
    }
  }

  // Create manual backup
  try {
    const { record } = await createDatabaseBackup("MANUAL", auth.user.id, body.notes || "Manual backup");
    await logAudit({
      userId: auth.user.id,
      action: "CREATE_BACKUP",
      entityType: "BackupRecord",
      entityId: record.id,
      summary: `Created manual backup ${record.fileName}`,
      ipAddress,
    });
    return NextResponse.json({ backup: record }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Backup failed" },
      { status: 500 }
    );
  }
}
