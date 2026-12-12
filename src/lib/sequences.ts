import { Prisma } from "@prisma/client";
import { getIndianFinancialYear } from "./date";

function padNum(num: number, width = 4): string {
  return String(num).padStart(width, "0");
}

/**
 * Generates collision-safe sequential codes by inspecting the highest existing suffix
 * inside a Prisma transaction.
 */
async function generatePrefixedSequence(
  prefixWithDash: string,
  width: number,
  findLatest: (prefix: string) => Promise<string | null>
): Promise<string> {
  const latest = await findLatest(prefixWithDash);
  let nextSeq = 1;
  if (latest) {
    const tail = latest.slice(prefixWithDash.length);
    const parsed = parseInt(tail, 10);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }
  return `${prefixWithDash}${padNum(nextSeq, width)}`;
}

export async function nextVoucherNumber(
  tx: Prisma.TransactionClient,
  prefix = "JV"
): Promise<string> {
  const fy = getIndianFinancialYear().shortLabel;
  const fullPrefix = `${prefix}-${fy}-`;
  return generatePrefixedSequence(fullPrefix, 4, async (p) => {
    const rec = await tx.journalEntry.findFirst({
      where: { voucherNumber: { startsWith: p } },
      orderBy: { voucherNumber: "desc" },
      select: { voucherNumber: true },
    });
    return rec?.voucherNumber ?? null;
  });
}

export async function nextChallanNumber(
  tx: Prisma.TransactionClient
): Promise<string> {
  const settings = await tx.companySettings.findUnique({ where: { id: "default" } });
  const prefix = settings?.challanPrefix || "CH";
  const padding = settings?.challanPadding || 4;
  const fy = getIndianFinancialYear().shortLabel;
  const fullPrefix = `${prefix}-${fy}-`;
  return generatePrefixedSequence(fullPrefix, padding, async (p) => {
    const rec = await tx.challan.findFirst({
      where: { challanNumber: { startsWith: p } },
      orderBy: { challanNumber: "desc" },
      select: { challanNumber: true },
    });
    return rec?.challanNumber ?? null;
  });
}

export async function nextInvoiceNumber(
  tx: Prisma.TransactionClient
): Promise<string> {
  const settings = await tx.companySettings.findUnique({ where: { id: "default" } });
  const prefix = settings?.invoicePrefix || "INV";
  const fy = getIndianFinancialYear().shortLabel;
  const fullPrefix = `${prefix}-${fy}-`;
  return generatePrefixedSequence(fullPrefix, 4, async (p) => {
    const rec = await tx.sale.findFirst({
      where: { invoiceNumber: { startsWith: p } },
      orderBy: { invoiceNumber: "desc" },
      select: { invoiceNumber: true },
    });
    return rec?.invoiceNumber ?? null;
  });
}

export async function nextPurchaseNumber(
  tx: Prisma.TransactionClient
): Promise<string> {
  const settings = await tx.companySettings.findUnique({ where: { id: "default" } });
  const prefix = settings?.billPrefix || "PUR";
  const fy = getIndianFinancialYear().shortLabel;
  const fullPrefix = `${prefix}-${fy}-`;
  return generatePrefixedSequence(fullPrefix, 4, async (p) => {
    const rec = await tx.purchase.findFirst({
      where: { purchaseNumber: { startsWith: p } },
      orderBy: { purchaseNumber: "desc" },
      select: { purchaseNumber: true },
    });
    return rec?.purchaseNumber ?? null;
  });
}

export async function nextBatchNumber(
  tx: Prisma.TransactionClient
): Promise<string> {
  const settings = await tx.companySettings.findUnique({ where: { id: "default" } });
  const prefix = settings?.batchPrefix || "BATCH";
  const fy = getIndianFinancialYear().shortLabel;
  const fullPrefix = `${prefix}-${fy}-`;
  return generatePrefixedSequence(fullPrefix, 4, async (p) => {
    const rec = await tx.productionBatch.findFirst({
      where: { batchNumber: { startsWith: p } },
      orderBy: { batchNumber: "desc" },
      select: { batchNumber: true },
    });
    return rec?.batchNumber ?? null;
  });
}

export async function nextSimpleCode(
  tx: Prisma.TransactionClient,
  model: "employee" | "party" | "jobWork" | "expense" | "transport" | "maintenance" | "payroll" | "payment" | "advance" | "machine" | "material" | "saleReturn" | "purchaseReturn",
  prefix: string
): Promise<string> {
  const fullPrefix = `${prefix}-`;
  return generatePrefixedSequence(fullPrefix, 4, async (p) => {
    switch (model) {
      case "employee": {
        const r = await tx.employee.findFirst({ where: { employeeCode: { startsWith: p } }, orderBy: { employeeCode: "desc" }, select: { employeeCode: true } });
        return r?.employeeCode ?? null;
      }
      case "party": {
        const r = await tx.party.findFirst({ where: { code: { startsWith: p } }, orderBy: { code: "desc" }, select: { code: true } });
        return r?.code ?? null;
      }
      case "jobWork": {
        const r = await tx.jobWork.findFirst({ where: { jobNumber: { startsWith: p } }, orderBy: { jobNumber: "desc" }, select: { jobNumber: true } });
        return r?.jobNumber ?? null;
      }
      case "expense": {
        const r = await tx.expense.findFirst({ where: { expenseNumber: { startsWith: p } }, orderBy: { expenseNumber: "desc" }, select: { expenseNumber: true } });
        return r?.expenseNumber ?? null;
      }
      case "transport": {
        const r = await tx.transportRecord.findFirst({ where: { transportNumber: { startsWith: p } }, orderBy: { transportNumber: "desc" }, select: { transportNumber: true } });
        return r?.transportNumber ?? null;
      }
      case "maintenance": {
        const r = await tx.machineMaintenance.findFirst({ where: { maintenanceNumber: { startsWith: p } }, orderBy: { maintenanceNumber: "desc" }, select: { maintenanceNumber: true } });
        return r?.maintenanceNumber ?? null;
      }
      case "payroll": {
        const r = await tx.payroll.findFirst({ where: { payrollNumber: { startsWith: p } }, orderBy: { payrollNumber: "desc" }, select: { payrollNumber: true } });
        return r?.payrollNumber ?? null;
      }
      case "payment": {
        const r = await tx.payment.findFirst({ where: { voucherNumber: { startsWith: p } }, orderBy: { voucherNumber: "desc" }, select: { voucherNumber: true } });
        return r?.voucherNumber ?? null;
      }
      case "advance": {
        const r = await tx.salaryAdvance.findFirst({ where: { advanceNumber: { startsWith: p } }, orderBy: { advanceNumber: "desc" }, select: { advanceNumber: true } });
        return r?.advanceNumber ?? null;
      }
      case "machine": {
        const r = await tx.machine.findFirst({ where: { machineCode: { startsWith: p } }, orderBy: { machineCode: "desc" }, select: { machineCode: true } });
        return r?.machineCode ?? null;
      }
      case "material": {
        const r = await tx.material.findFirst({ where: { code: { startsWith: p } }, orderBy: { code: "desc" }, select: { code: true } });
        return r?.code ?? null;
      }
      case "saleReturn": {
        const r = await tx.saleReturn.findFirst({ where: { returnNumber: { startsWith: p } }, orderBy: { returnNumber: "desc" }, select: { returnNumber: true } });
        return r?.returnNumber ?? null;
      }
      case "purchaseReturn": {
        const r = await tx.purchaseReturn.findFirst({ where: { returnNumber: { startsWith: p } }, orderBy: { returnNumber: "desc" }, select: { returnNumber: true } });
        return r?.returnNumber ?? null;
      }
    }
  });
}
