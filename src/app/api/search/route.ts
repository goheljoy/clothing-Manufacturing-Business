import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { formatINR } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if ("error" in auth) return auth.error;

  const q = new URL(req.url).searchParams.get("q")?.trim() || "";
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  const [employees, parties, challans, batches, expenses, journals] = await Promise.all([
    prisma.employee.findMany({
      where: {
        OR: [
          { fullName: { contains: q, mode: "insensitive" } },
          { employeeCode: { contains: q, mode: "insensitive" } },
          { mobile: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 5,
    }),
    prisma.party.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { code: { contains: q, mode: "insensitive" } },
          { mobile: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 5,
    }),
    prisma.challan.findMany({
      where: {
        OR: [
          { challanNumber: { contains: q, mode: "insensitive" } },
          { partyName: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 5,
    }),
    prisma.productionBatch.findMany({
      where: {
        OR: [
          { batchNumber: { contains: q, mode: "insensitive" } },
          { designNumber: { contains: q, mode: "insensitive" } },
          { productName: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 5,
    }),
    prisma.expense.findMany({
      where: {
        OR: [
          { expenseNumber: { contains: q, mode: "insensitive" } },
          { paidTo: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 5,
    }),
    prisma.journalEntry.findMany({
      where: {
        OR: [
          { voucherNumber: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 5,
    }),
  ]);

  const results = [
    ...employees.map((e) => ({
      type: "Employee",
      id: e.id,
      title: `${e.fullName} (${e.employeeCode})`,
      subtitle: `${e.department} • ${e.designation}`,
      href: "/employees",
    })),
    ...parties.map((p) => ({
      type: "Party",
      id: p.id,
      title: `${p.name} (${p.code})`,
      subtitle: `${p.partyType.replace("_", " ")} • ${p.mobile || ""}`,
      href: "/parties",
    })),
    ...challans.map((c) => ({
      type: "Challan",
      id: c.id,
      title: c.challanNumber,
      subtitle: `${c.challanType.replace(/_/g, " ")} • ${c.partyName}`,
      href: "/challans",
    })),
    ...batches.map((b) => ({
      type: "Production",
      id: b.id,
      title: `${b.batchNumber} • Design ${b.designNumber}`,
      subtitle: `${b.productName} (${b.currentStage.replace(/_/g, " ")})`,
      href: "/production",
    })),
    ...expenses.map((ex) => ({
      type: "Expense",
      id: ex.id,
      title: `${ex.expenseNumber} • ${ex.paidTo}`,
      subtitle: formatINR(ex.amount),
      href: "/expenses",
    })),
    ...journals.map((j) => ({
      type: "Transaction",
      id: j.id,
      title: j.voucherNumber,
      subtitle: j.description,
      href: "/accounts",
    })),
  ];

  return NextResponse.json({ results });
}
