import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { formatDateDDMMYYYY } from "@/lib/date";
import { d, formatINR } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if ("error" in auth) return auth.error;

  const today = new Date();
  const in14Days = new Date(today.getTime() + 14 * 24 * 60 * 60 * 1000);

  const [unpaidPayrolls, overdueSales, pendingPurchases, materials, pendingJobs, dueMachines] =
    await Promise.all([
      prisma.payroll.findMany({
        where: { status: { in: ["UNPAID", "PARTIAL"] } },
        include: { employee: { select: { fullName: true } } },
        take: 10,
      }),
      prisma.sale.findMany({
        where: {
          status: { in: ["FINALIZED", "PARTIAL"] },
          dueDate: { lt: today },
        },
        include: { party: { select: { name: true } } },
        take: 10,
      }),
      prisma.purchase.findMany({
        where: { status: { in: ["FINALIZED", "PARTIAL"] } },
        include: { party: { select: { name: true } } },
        take: 10,
      }),
      prisma.material.findMany({ where: { isActive: true } }),
      prisma.jobWork.findMany({
        where: { status: { in: ["ISSUED", "PARTIAL_RETURN"] } },
        include: { party: { select: { name: true } } },
        take: 10,
      }),
      prisma.machine.findMany({
        where: {
          isActive: true,
          nextServiceDate: { lte: in14Days },
        },
        take: 10,
      }),
    ]);

  const items: {
    id: string;
    severity: "warning" | "danger" | "info";
    title: string;
    description: string;
    href: string;
  }[] = [];

  for (const p of unpaidPayrolls) {
    const bal = d(p.netPayable).minus(d(p.paidAmount));
    items.push({
      id: `pay-${p.id}`,
      severity: "warning",
      title: `Pending Salary: ${p.employee.fullName}`,
      description: `${p.month}/${p.year} balance ${formatINR(bal)}`,
      href: "/employees",
    });
  }

  for (const s of overdueSales) {
    items.push({
      id: `sale-${s.id}`,
      severity: "danger",
      title: `Overdue Customer Payment: ${s.party.name}`,
      description: `${s.invoiceNumber} • ${formatINR(s.outstandingAmount)} due`,
      href: "/sales-purchases",
    });
  }

  for (const pur of pendingPurchases) {
    items.push({
      id: `pur-${pur.id}`,
      severity: "warning",
      title: `Pending Supplier Payment: ${pur.party.name}`,
      description: `${pur.purchaseNumber} • ${formatINR(pur.outstandingAmount)} pending`,
      href: "/sales-purchases",
    });
  }

  for (const m of materials) {
    if (d(m.currentStock).lessThanOrEqualTo(d(m.reorderLevel))) {
      items.push({
        id: `mat-${m.id}`,
        severity: "danger",
        title: `Low Stock: ${m.name}`,
        description: `Available ${d(m.currentStock).toNumber()} ${m.unitCode} (Min: ${d(m.reorderLevel).toNumber()})`,
        href: "/inventory",
      });
    }
  }

  for (const j of pendingJobs) {
    items.push({
      id: `jw-${j.id}`,
      severity: "info",
      title: `Pending Job Work: ${j.party.name}`,
      description: `${j.jobNumber} • ${d(j.pendingQuantity).toNumber()} pcs pending`,
      href: "/job-work",
    });
  }

  for (const mch of dueMachines) {
    items.push({
      id: `mch-${mch.id}`,
      severity: "warning",
      title: `Machine Service Due: ${mch.name}`,
      description: `Next service: ${formatDateDDMMYYYY(mch.nextServiceDate)}`,
      href: "/machines",
    });
  }

  // Free-tier usage alerts (Supabase 500 MB DB & 1 GB Storage)
  try {
    const [dbSizeRow, fileAgg, backupAgg] = await Promise.all([
      prisma.$queryRaw<{ bytes: bigint | number }[]>`SELECT pg_database_size(current_database()) AS bytes`.catch(
        () => [{ bytes: 0 }]
      ),
      prisma.fileAttachment.aggregate({ _sum: { sizeBytes: true } }),
      prisma.backupRecord.aggregate({ _sum: { sizeBytes: true } }),
    ]);
    const dbBytes = Number(dbSizeRow?.[0]?.bytes ?? 0);
    const storageBytes = Number(fileAgg._sum.sizeBytes ?? 0) + Number(backupAgg._sum.sizeBytes ?? 0);
    const dbPct = Math.round((dbBytes / (500 * 1024 * 1024)) * 100);
    const stPct = Math.round((storageBytes / (1024 * 1024 * 1024)) * 100);
    if (dbPct >= 80) {
      items.push({
        id: "sys-db-quota",
        severity: "danger",
        title: `Free Database Quota Warning (${dbPct}%)`,
        description: `Database reached ${dbPct}% of 500 MB free limit. Review backups in Settings.`,
        href: "/settings",
      });
    }
    if (stPct >= 80) {
      items.push({
        id: "sys-storage-quota",
        severity: "warning",
        title: `Free Storage Quota Warning (${stPct}%)`,
        description: `Files & backups reached ${stPct}% of 1 GB free limit.`,
        href: "/settings",
      });
    }
  } catch {
    // non-blocking
  }

  return NextResponse.json({ items });
}
