import { NextRequest, NextResponse } from "next/server";
import { getCashFlowReport, getProfitAndLoss } from "@/lib/accounting-reports";
import { requireApiAuth } from "@/lib/auth";
import { formatDateDDMMYYYY, getDateRangePreset } from "@/lib/date";
import { add, d, mul, round2, sub } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "viewReports");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const reportType = searchParams.get("type") || "daily";
  const preset = (searchParams.get("preset") || "monthly") as
    | "daily"
    | "weekly"
    | "monthly"
    | "yearly"
    | "custom";
  const start = searchParams.get("start");
  const end = searchParams.get("end");
  const { startDate, endDate } = getDateRangePreset(preset, start, end);

  switch (reportType) {
    case "daily":
    case "monthly":
    case "yearly":
    case "pnl": {
      const pnl = await getProfitAndLoss(startDate, endDate);
      const rows = [
        ...pnl.incomeAccounts.map((a) => ({ section: "Income", code: a.code, account: a.name, amount: a.amount })),
        ...pnl.cogsAccounts.map((a) => ({ section: "COGS", code: a.code, account: a.name, amount: a.amount })),
        ...pnl.directExpenseAccounts.map((a) => ({ section: "Direct Expense", code: a.code, account: a.name, amount: a.amount })),
        ...pnl.operatingExpenseAccounts.map((a) => ({ section: "Operating Expense", code: a.code, account: a.name, amount: a.amount })),
      ];
      return NextResponse.json({ title: "Business & Profit/Loss Report", summary: pnl, rows });
    }

    case "cashflow": {
      const cf = await getCashFlowReport(startDate, endDate);
      return NextResponse.json({
        title: "Cash Flow Report",
        summary: cf,
        rows: cf.items.map((i) => ({
          date: formatDateDDMMYYYY(i.date),
          voucher: i.voucherNumber,
          type: i.voucherType,
          account: i.accountName,
          description: i.description,
          inflow: i.inflow,
          outflow: i.outflow,
        })),
      });
    }

    case "expense-category": {
      const expenses = await prisma.expense.findMany({
        where: { status: "APPROVED", expenseDate: { gte: startDate, lte: endDate } },
        include: { category: true },
      });
      const map = new Map<string, { category: string; count: number; totalAmount: number }>();
      for (const e of expenses) {
        const prev = map.get(e.category.name) ?? { category: e.category.name, count: 0, totalAmount: 0 };
        prev.count += 1;
        prev.totalAmount = round2(add(prev.totalAmount, e.amount)).toNumber();
        map.set(e.category.name, prev);
      }
      return NextResponse.json({
        title: "Expense Category Report",
        rows: Array.from(map.values()).sort((a, b) => b.totalAmount - a.totalAmount),
      });
    }

    case "salary": {
      const payrolls = await prisma.payroll.findMany({
        include: { employee: { select: { employeeCode: true, fullName: true, department: true } } },
        orderBy: [{ year: "desc" }, { month: "desc" }],
      });
      return NextResponse.json({
        title: "Employee Salary Report",
        rows: payrolls.map((p) => ({
          payrollNumber: p.payrollNumber,
          employee: `${p.employee.fullName} (${p.employee.employeeCode})`,
          department: p.employee.department,
          period: `${p.month}/${p.year}`,
          grossSalary: d(p.grossSalary).toNumber(),
          advanceDeducted: d(p.advanceDeducted).toNumber(),
          netPayable: d(p.netPayable).toNumber(),
          paidAmount: d(p.paidAmount).toNumber(),
          status: p.status,
        })),
      });
    }

    case "attendance": {
      const attendances = await prisma.attendance.findMany({
        where: { date: { gte: startDate, lte: endDate } },
        include: { employee: { select: { employeeCode: true, fullName: true, department: true } } },
        orderBy: { date: "desc" },
      });
      return NextResponse.json({
        title: "Attendance Report",
        rows: attendances.map((a) => ({
          date: formatDateDDMMYYYY(a.date),
          employeeCode: a.employee.employeeCode,
          employeeName: a.employee.fullName,
          department: a.employee.department,
          status: a.status,
          overtimeHours: d(a.overtimeHours).toNumber(),
          pieceCount: d(a.pieceCount).toNumber(),
        })),
      });
    }

    case "stock": {
      const materials = await prisma.material.findMany({
        where: { isActive: true },
        include: { category: true },
        orderBy: { code: "asc" },
      });
      return NextResponse.json({
        title: "Raw Material Stock Report",
        rows: materials.map((m) => ({
          code: m.code,
          name: m.name,
          category: m.category.name,
          color: m.color || "-",
          unit: m.unitCode,
          currentStock: d(m.currentStock).toNumber(),
          reorderLevel: d(m.reorderLevel).toNumber(),
          averageCost: d(m.averageCost).toNumber(),
          valuation: round2(mul(m.currentStock, m.averageCost)).toNumber(),
          alert: d(m.currentStock).lessThanOrEqualTo(d(m.reorderLevel)) ? "LOW STOCK" : "OK",
        })),
      });
    }

    case "consumption": {
      const items = await prisma.productionConsumption.findMany({
        where: { consumedAt: { gte: startDate, lte: endDate } },
        include: {
          batch: { select: { batchNumber: true, designNumber: true, productName: true } },
          material: { select: { code: true, name: true, unitCode: true } },
        },
        orderBy: { consumedAt: "desc" },
      });
      return NextResponse.json({
        title: "Material Consumption Report",
        rows: items.map((c) => ({
          date: formatDateDDMMYYYY(c.consumedAt),
          batchNumber: c.batch.batchNumber,
          designNumber: c.batch.designNumber,
          material: `${c.material.name} (${c.material.code})`,
          quantity: `${d(c.quantity).toNumber()} ${c.material.unitCode}`,
          unitCost: d(c.unitCost).toNumber(),
          totalCost: d(c.totalCost).toNumber(),
        })),
      });
    }

    case "production":
    case "batch-cost": {
      const batches = await prisma.productionBatch.findMany({
        where: { startDate: { gte: startDate, lte: endDate } },
        include: { category: true },
        orderBy: { startDate: "desc" },
      });
      return NextResponse.json({
        title: reportType === "batch-cost" ? "Batch-Wise Manufacturing Cost Report" : "Production Report",
        rows: batches.map((b) => ({
          batchNumber: b.batchNumber,
          designNumber: b.designNumber,
          category: b.category.name,
          productName: b.productName,
          stage: b.currentStage.replace(/_/g, " "),
          plannedQty: b.plannedQty,
          completedQty: b.completedQty,
          rejectedQty: b.rejectedQty,
          fabricCost: d(b.fabricCost).toNumber(),
          accessoriesCost: d(b.accessoriesCost).toNumber(),
          laborAndJobCosts: round2(add(b.cuttingCost, b.stitchingCost, b.embroideryCost, b.finishingCost, b.allocatedLaborCost)).toNumber(),
          overheads: round2(add(b.allocatedMachinePowerCost, b.packagingCost, b.transportCost, b.otherOverheadCost)).toNumber(),
          totalCost: d(b.totalCost).toNumber(),
          costPerPiece: d(b.costPerPiece).toNumber(),
        })),
      });
    }

    case "profitability": {
      const saleItems = await prisma.saleItem.findMany({
        where: { sale: { saleDate: { gte: startDate, lte: endDate }, status: { not: "CANCELLED" } } },
        include: { batch: true },
      });
      const map = new Map<string, { product: string; soldQty: number; revenue: number; estCost: number; profit: number }>();
      for (const si of saleItems) {
        const key = si.designNumber || si.productName;
        const prev = map.get(key) ?? { product: `${si.productName} (${si.designNumber || "-"})`, soldQty: 0, revenue: 0, estCost: 0, profit: 0 };
        const qty = d(si.quantity).toNumber();
        const rev = round2(sub(si.lineTotal, si.gstAmount)).toNumber();
        const unitCost = si.batch ? d(si.batch.costPerPiece).toNumber() : 0;
        const cost = round2(mul(qty, unitCost)).toNumber();
        prev.soldQty += qty;
        prev.revenue = round2(add(prev.revenue, rev)).toNumber();
        prev.estCost = round2(add(prev.estCost, cost)).toNumber();
        prev.profit = round2(sub(prev.revenue, prev.estCost)).toNumber();
        map.set(key, prev);
      }
      return NextResponse.json({ title: "Product-Wise Profitability Report", rows: Array.from(map.values()) });
    }

    case "job-worker": {
      const jobs = await prisma.jobWork.findMany({
        where: { issueDate: { gte: startDate, lte: endDate } },
        include: { party: { select: { name: true } } },
        orderBy: { issueDate: "desc" },
      });
      return NextResponse.json({
        title: "Job Worker Report",
        rows: jobs.map((j) => ({
          jobNumber: j.jobNumber,
          jobWorker: j.party.name,
          workType: j.workType,
          designNumber: j.designNumber,
          issued: d(j.quantityIssued).toNumber(),
          received: d(j.quantityReceived).toNumber(),
          pending: d(j.pendingQuantity).toNumber(),
          totalAmount: d(j.totalAmount).toNumber(),
          paidAmount: d(j.paidAmount).toNumber(),
          outstanding: d(j.outstandingAmount).toNumber(),
          status: j.status,
        })),
      });
    }

    case "machine-maintenance": {
      const maints = await prisma.machineMaintenance.findMany({
        where: { repairDate: { gte: startDate, lte: endDate }, status: "APPROVED" },
        include: { machine: { select: { machineCode: true, name: true } } },
        orderBy: { repairDate: "desc" },
      });
      return NextResponse.json({
        title: "Machine Maintenance Report",
        rows: maints.map((m) => ({
          date: formatDateDDMMYYYY(m.repairDate),
          number: m.maintenanceNumber,
          machine: `${m.machine.name} (${m.machine.machineCode})`,
          problem: m.problemDescription,
          technician: m.technicianName,
          serviceCharges: d(m.serviceCharges).toNumber(),
          sparePartsCost: d(m.sparePartsCost).toNumber(),
          totalCost: d(m.totalCost).toNumber(),
          downtimeHours: d(m.downtimeHours).toNumber(),
        })),
      });
    }

    case "transport": {
      const recs = await prisma.transportRecord.findMany({
        where: { transportDate: { gte: startDate, lte: endDate }, status: "APPROVED" },
        orderBy: { transportDate: "desc" },
      });
      return NextResponse.json({
        title: "Transport & Porter Expense Report",
        rows: recs.map((r) => ({
          date: formatDateDDMMYYYY(r.transportDate),
          number: r.transportNumber,
          provider: r.providerName,
          route: `${r.pickupLocation} -> ${r.deliveryLocation}`,
          goods: r.goodsDescription,
          porterCharge: d(r.porterCharge).toNumber(),
          loadingUnloading: round2(add(r.loadingCharge, r.unloadingCharge)).toNumber(),
          totalCost: d(r.totalCost).toNumber(),
          paymentStatus: r.paymentStatus,
        })),
      });
    }

    case "party-outstanding": {
      const parties = await prisma.party.findMany({
        where: { isActive: true },
        include: {
          sales: { where: { status: { not: "CANCELLED" } }, select: { outstandingAmount: true } },
          purchases: { where: { status: { not: "CANCELLED" } }, select: { outstandingAmount: true } },
          jobWorks: { where: { status: { not: "CANCELLED" } }, select: { outstandingAmount: true } },
        },
      });
      return NextResponse.json({
        title: "Party Outstanding Report",
        rows: parties.map((p) => {
          const rec = p.sales.reduce((s, r) => add(s, r.outstandingAmount), d(0));
          const payPur = p.purchases.reduce((s, r) => add(s, r.outstandingAmount), d(0));
          const payJw = p.jobWorks.reduce((s, r) => add(s, r.outstandingAmount), d(0));
          return {
            code: p.code,
            name: p.name,
            type: p.partyType.replace(/_/g, " "),
            mobile: p.mobile || "-",
            receivable: round2(rec).toNumber(),
            payable: round2(add(payPur, payJw)).toNumber(),
          };
        }),
      });
    }

    case "sales-purchase":
    case "gst-summary": {
      const [sales, purchases] = await Promise.all([
        prisma.sale.findMany({
          where: { saleDate: { gte: startDate, lte: endDate }, status: { not: "CANCELLED" } },
          include: { party: { select: { name: true, gstin: true } } },
        }),
        prisma.purchase.findMany({
          where: { purchaseDate: { gte: startDate, lte: endDate }, status: { not: "CANCELLED" } },
          include: { party: { select: { name: true, gstin: true } } },
        }),
      ]);
      const rows = [
        ...sales.map((s) => ({
          type: "SALE",
          date: formatDateDDMMYYYY(s.saleDate),
          number: s.invoiceNumber,
          party: s.party.name,
          gstin: s.party.gstin || "-",
          taxableValue: round2(sub(s.totalAmount, s.gstAmount)).toNumber(),
          gstAmount: d(s.gstAmount).toNumber(),
          totalAmount: d(s.totalAmount).toNumber(),
          outstanding: d(s.outstandingAmount).toNumber(),
        })),
        ...purchases.map((p) => ({
          type: "PURCHASE",
          date: formatDateDDMMYYYY(p.purchaseDate),
          number: p.purchaseNumber,
          party: p.party.name,
          gstin: p.party.gstin || "-",
          taxableValue: round2(sub(p.totalAmount, p.gstAmount)).toNumber(),
          gstAmount: d(p.gstAmount).toNumber(),
          totalAmount: d(p.totalAmount).toNumber(),
          outstanding: d(p.outstandingAmount).toNumber(),
        })),
      ];
      return NextResponse.json({
        title: reportType === "gst-summary" ? "GST Summary Report" : "Sales & Purchase Report",
        rows,
      });
    }

    default:
      return NextResponse.json({ error: "Unknown report type" }, { status: 400 });
  }
}
