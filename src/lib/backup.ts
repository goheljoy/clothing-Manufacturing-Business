import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "./prisma";
import { getBackupsBucketName, getBackupsDir } from "./storage";
import {
  deleteFromSupabaseStorage,
  downloadFromSupabaseStorage,
  isSupabaseStorageConfigured,
  uploadToSupabaseStorage,
} from "./supabase";

export interface BackupPayload {
  version: string;
  createdAt: string;
  tables: Record<string, unknown[]>;
}

export async function buildBackupJsonSnapshot(): Promise<{
  jsonContent: string;
  checksum: string;
  sizeBytes: number;
}> {
  const data = await prisma.$transaction(
    async (tx) => {
      const [
        companySettings,
        users,
        accounts,
        parties,
        employees,
        attendances,
        salaryAdvances,
        payrolls,
        materialCategories,
        measurementUnits,
        materials,
        stockMovements,
        productCategories,
        productionBatches,
        productionStageProgress,
        productionConsumption,
        challans,
        challanItems,
        jobWorks,
        jobWorkReceipts,
        expenseCategories,
        expenses,
        transportRecords,
        machines,
        machineMaintenances,
        sales,
        saleItems,
        saleReturns,
        purchases,
        purchaseItems,
        purchaseReturns,
        payments,
        journalEntries,
        journalLines,
      ] = await Promise.all([
        tx.companySettings.findMany(),
        tx.user.findMany({
          select: {
            id: true,
            userId: true,
            name: true,
            mobile: true,
            passwordHash: true,
            role: true,
            permissions: true,
            language: true,
            theme: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        tx.account.findMany(),
        tx.party.findMany(),
        tx.employee.findMany(),
        tx.attendance.findMany(),
        tx.salaryAdvance.findMany(),
        tx.payroll.findMany(),
        tx.materialCategory.findMany(),
        tx.measurementUnit.findMany(),
        tx.material.findMany(),
        tx.stockMovement.findMany(),
        tx.productCategory.findMany(),
        tx.productionBatch.findMany(),
        tx.productionStageProgress.findMany(),
        tx.productionConsumption.findMany(),
        tx.challan.findMany(),
        tx.challanItem.findMany(),
        tx.jobWork.findMany(),
        tx.jobWorkReceipt.findMany(),
        tx.expenseCategory.findMany(),
        tx.expense.findMany(),
        tx.transportRecord.findMany(),
        tx.machine.findMany(),
        tx.machineMaintenance.findMany(),
        tx.sale.findMany(),
        tx.saleItem.findMany(),
        tx.saleReturn.findMany(),
        tx.purchase.findMany(),
        tx.purchaseItem.findMany(),
        tx.purchaseReturn.findMany(),
        tx.payment.findMany(),
        tx.journalEntry.findMany(),
        tx.journalLine.findMany(),
      ]);

      return {
        companySettings,
        users,
        accounts,
        parties,
        employees,
        attendances,
        salaryAdvances,
        payrolls,
        materialCategories,
        measurementUnits,
        materials,
        stockMovements,
        productCategories,
        productionBatches,
        productionStageProgress,
        productionConsumption,
        challans,
        challanItems,
        jobWorks,
        jobWorkReceipts,
        expenseCategories,
        expenses,
        transportRecords,
        machines,
        machineMaintenances,
        sales,
        saleItems,
        saleReturns,
        purchases,
        purchaseItems,
        purchaseReturns,
        payments,
        journalEntries,
        journalLines,
      };
    },
    { maxWait: 20000, timeout: 60000 }
  );

  const payload: BackupPayload = {
    version: "1.0",
    createdAt: new Date().toISOString(),
    tables: data,
  };

  const jsonContent = JSON.stringify(payload, null, 2);
  const checksum = crypto.createHash("sha256").update(jsonContent).digest("hex");
  const sizeBytes = Buffer.byteLength(jsonContent, "utf8");
  return { jsonContent, checksum, sizeBytes };
}

/**
 * Generates a consistent JSON database snapshot across all business tables,
 * stores it in Supabase Storage (when configured) or local disk,
 * records metadata + SHA-256 checksum, and applies retention cleanup.
 */
export async function createDatabaseBackup(
  type: "MANUAL" | "AUTO",
  createdById?: string | null,
  notes?: string
) {
  const { jsonContent, checksum, sizeBytes } = await buildBackupJsonSnapshot();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `siddhi-vinayak-backup-${type.toLowerCase()}-${stamp}.json`;

  if (isSupabaseStorageConfigured()) {
    await uploadToSupabaseStorage(
      getBackupsBucketName(),
      fileName,
      jsonContent,
      "application/json"
    );
  } else {
    const backupsDir = getBackupsDir();
    await fs.mkdir(backupsDir, { recursive: true });
    await fs.writeFile(path.join(backupsDir, fileName), jsonContent, "utf8");
  }

  const record = await prisma.backupRecord.create({
    data: {
      fileName,
      sizeBytes,
      type,
      format: "JSON",
      checksum,
      status: "COMPLETED",
      notes: notes ?? null,
      createdById: createdById ?? null,
    },
  });

  if (type === "AUTO") {
    await prisma.companySettings.updateMany({
      where: { id: "default" },
      data: { lastAutoBackupAt: new Date() },
    });
  }

  // Enforce retention policy
  const settings = await prisma.companySettings.findUnique({ where: { id: "default" } });
  const retentionDays = settings?.backupRetentionDays ?? 30;
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const expired = await prisma.backupRecord.findMany({
    where: { createdAt: { lt: cutoff }, type: "AUTO" },
  });

  for (const old of expired) {
    if (isSupabaseStorageConfigured()) {
      await deleteFromSupabaseStorage(getBackupsBucketName(), path.basename(old.fileName));
    } else {
      const oldPath = path.join(getBackupsDir(), path.basename(old.fileName));
      await fs.unlink(oldPath).catch(() => {});
    }
    await prisma.backupRecord.delete({ where: { id: old.id } }).catch(() => {});
  }

  return { record, jsonContent };
}

export async function readBackupFileBuffer(fileName: string): Promise<Buffer | null> {
  const cleanName = path.basename(fileName);
  if (isSupabaseStorageConfigured()) {
    return downloadFromSupabaseStorage(getBackupsBucketName(), cleanName);
  }
  const dir = getBackupsDir();
  const filePath = path.resolve(dir, cleanName);
  if (!filePath.startsWith(dir)) {
    throw new Error("Invalid backup path");
  }
  return fs.readFile(filePath);
}

/**
 * Checks if an automatic daily backup is due and runs it safely.
 */
export async function maybeRunDailyAutoBackup(): Promise<void> {
  try {
    const settings = await prisma.companySettings.findUnique({ where: { id: "default" } });
    if (!settings || !settings.autoBackupEnabled) return;
    const now = Date.now();
    const last = settings.lastAutoBackupAt?.getTime() ?? 0;
    if (now - last >= 24 * 60 * 60 * 1000) {
      await createDatabaseBackup("AUTO", null, "Scheduled automatic daily backup");
    }
  } catch {
    // Non-blocking background maintenance
  }
}

export async function restoreDatabaseFromBackupPayload(
  payload: BackupPayload
): Promise<void> {
  if (!payload || payload.version !== "1.0" || !payload.tables) {
    throw new Error("Invalid backup file format.");
  }

  const t = payload.tables as Record<string, any[]>;

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`
        TRUNCATE TABLE
          "JournalLine", "JournalEntry", "Payment",
          "PurchaseReturn", "PurchaseItem", "Purchase",
          "SaleReturn", "SaleItem", "Sale",
          "MachineMaintenance", "Machine",
          "TransportRecord", "Expense", "ExpenseCategory",
          "JobWorkReceipt", "JobWork",
          "ChallanItem", "Challan",
          "ProductionConsumption", "ProductionStageProgress", "ProductionBatch", "ProductCategory",
          "StockMovement", "Material", "MeasurementUnit", "MaterialCategory",
          "Payroll", "SalaryAdvance", "Attendance", "Employee",
          "Party", "Account", "CompanySettings"
        CASCADE
      `);

      if (t.companySettings?.length) await tx.companySettings.createMany({ data: t.companySettings });
      if (t.accounts?.length) await tx.account.createMany({ data: t.accounts });
      if (t.parties?.length) await tx.party.createMany({ data: t.parties });
      if (t.employees?.length) await tx.employee.createMany({ data: t.employees });
      if (t.attendances?.length) await tx.attendance.createMany({ data: t.attendances });
      if (t.salaryAdvances?.length) await tx.salaryAdvance.createMany({ data: t.salaryAdvances });
      if (t.payrolls?.length) await tx.payroll.createMany({ data: t.payrolls });
      if (t.materialCategories?.length) await tx.materialCategory.createMany({ data: t.materialCategories });
      if (t.measurementUnits?.length) await tx.measurementUnit.createMany({ data: t.measurementUnits });
      if (t.materials?.length) await tx.material.createMany({ data: t.materials });
      if (t.stockMovements?.length) await tx.stockMovement.createMany({ data: t.stockMovements });
      if (t.productCategories?.length) await tx.productCategory.createMany({ data: t.productCategories });
      if (t.productionBatches?.length) await tx.productionBatch.createMany({ data: t.productionBatches });
      if (t.productionStageProgress?.length) await tx.productionStageProgress.createMany({ data: t.productionStageProgress });
      if (t.productionConsumption?.length) await tx.productionConsumption.createMany({ data: t.productionConsumption });
      if (t.challans?.length) await tx.challan.createMany({ data: t.challans });
      if (t.challanItems?.length) await tx.challanItem.createMany({ data: t.challanItems });
      if (t.jobWorks?.length) await tx.jobWork.createMany({ data: t.jobWorks });
      if (t.jobWorkReceipts?.length) await tx.jobWorkReceipt.createMany({ data: t.jobWorkReceipts });
      if (t.expenseCategories?.length) await tx.expenseCategory.createMany({ data: t.expenseCategories });
      if (t.expenses?.length) await tx.expense.createMany({ data: t.expenses });
      if (t.transportRecords?.length) await tx.transportRecord.createMany({ data: t.transportRecords });
      if (t.machines?.length) await tx.machine.createMany({ data: t.machines });
      if (t.machineMaintenances?.length) await tx.machineMaintenance.createMany({ data: t.machineMaintenances });
      if (t.sales?.length) await tx.sale.createMany({ data: t.sales });
      if (t.saleItems?.length) await tx.saleItem.createMany({ data: t.saleItems });
      if (t.saleReturns?.length) await tx.saleReturn.createMany({ data: t.saleReturns });
      if (t.purchases?.length) await tx.purchase.createMany({ data: t.purchases });
      if (t.purchaseItems?.length) await tx.purchaseItem.createMany({ data: t.purchaseItems });
      if (t.purchaseReturns?.length) await tx.purchaseReturn.createMany({ data: t.purchaseReturns });
      if (t.payments?.length) await tx.payment.createMany({ data: t.payments });
      if (t.journalEntries?.length) await tx.journalEntry.createMany({ data: t.journalEntries });
      if (t.journalLines?.length) await tx.journalLine.createMany({ data: t.journalLines });
    },
    { maxWait: 20000, timeout: 60000 }
  );
}
