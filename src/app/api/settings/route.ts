import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const updateSettingsSchema = z.object({
  companyName: z.string().trim().min(2).max(150).optional(),
  logoFileId: z.string().nullable().optional(),
  address: z.string().trim().min(3).max(400).optional(),
  mobile: z.string().trim().min(5).max(40).optional(),
  gstin: z.string().max(20).nullable().optional(),
  financialYearStartMonth: z.coerce.number().int().min(1).max(12).optional(),
  activeFinancialYear: z.string().trim().min(4).max(20).optional(),
  challanPrefix: z.string().trim().min(1).max(10).optional(),
  challanPadding: z.coerce.number().int().min(3).max(6).optional(),
  invoicePrefix: z.string().trim().min(1).max(10).optional(),
  billPrefix: z.string().trim().min(1).max(10).optional(),
  batchPrefix: z.string().trim().min(1).max(10).optional(),
  defaultLanguage: z.enum(["en", "hi", "gu"]).optional(),
  autoBackupEnabled: z.boolean().optional(),
  backupRetentionDays: z.coerce.number().int().min(1).max(365).optional(),
  printPaperSize: z.enum(["A4", "A5"]).optional(),
  printCopies: z.enum(["ORIGINAL", "ORIGINAL_DUPLICATE"]).optional(),
  printFooterNote: z.string().max(400).optional(),
  showGstinOnPrint: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if ("error" in auth) return auth.error;

  const [settings, productCategories, materialCategories, units, expenseCategories, auditLogs] =
    await Promise.all([
      prisma.companySettings.findUnique({ where: { id: "default" } }),
      prisma.productCategory.findMany({ orderBy: { name: "asc" } }),
      prisma.materialCategory.findMany({ orderBy: { name: "asc" } }),
      prisma.measurementUnit.findMany({ orderBy: { name: "asc" } }),
      prisma.expenseCategory.findMany({ orderBy: { name: "asc" } }),
      prisma.auditLog.findMany({
        include: { user: { select: { userId: true, name: true } } },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
    ]);

  return NextResponse.json({
    settings,
    productCategories,
    materialCategories,
    units,
    expenseCategories,
    auditLogs,
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageSettings");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const ipAddress = await getClientIp(req);

  if (body.action === "ADD_PRODUCT_CATEGORY") {
    const name = String(body.name || "").trim();
    if (name.length < 2) return NextResponse.json({ error: "Name too short" }, { status: 400 });
    const created = await prisma.productCategory.create({ data: { name, isDefault: false } });
    return NextResponse.json({ productCategory: created }, { status: 201 });
  }

  if (body.action === "ADD_MATERIAL_CATEGORY") {
    const name = String(body.name || "").trim();
    const isFabric = Boolean(body.isFabric);
    if (name.length < 2) return NextResponse.json({ error: "Name too short" }, { status: 400 });
    const created = await prisma.materialCategory.create({ data: { name, isFabric, isDefault: false } });
    return NextResponse.json({ materialCategory: created }, { status: 201 });
  }

  if (body.action === "ADD_UNIT") {
    const code = String(body.code || "").trim().toUpperCase();
    const name = String(body.name || "").trim();
    if (!code || !name) return NextResponse.json({ error: "Code and Name required" }, { status: 400 });
    const created = await prisma.measurementUnit.create({ data: { code, name, isDefault: false } });
    return NextResponse.json({ unit: created }, { status: 201 });
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid settings input" },
      { status: 400 }
    );
  }

  const updated = await prisma.companySettings.update({
    where: { id: "default" },
    data: {
      ...parsed.data,
      updatedById: auth.user.id,
    },
  });

  await logAudit({
    userId: auth.user.id,
    action: "UPDATE_SETTINGS",
    entityType: "CompanySettings",
    entityId: "default",
    summary: "Updated company settings",
    newData: parsed.data,
    ipAddress,
  });

  return NextResponse.json({ settings: updated });
}
