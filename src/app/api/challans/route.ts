import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, mul, round2, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";
import { nextChallanNumber } from "@/lib/sequences";

const itemSchema = z.object({
  itemDescription: z.string().trim().min(1).max(200),
  designNumber: z.string().trim().max(60).optional().nullable(),
  color: z.string().trim().max(60).optional().nullable(),
  size: z.string().trim().max(40).optional().nullable(),
  quantity: z.coerce.number().positive(),
  unit: z.string().trim().min(1).max(30),
  rate: z.coerce.number().min(0).default(0),
});

const createSchema = z.object({
  challanType: z.enum([
    "MATERIAL_INWARD",
    "MATERIAL_OUTWARD",
    "JOB_WORK",
    "DELIVERY",
    "MATERIAL_RETURN",
  ]),
  challanDate: z.string(),
  partyId: z.string().optional().nullable(),
  partyName: z.string().trim().min(2).max(150),
  partyAddress: z.string().max(300).optional().nullable(),
  partyMobile: z.string().max(30).optional().nullable(),
  transportDetails: z.string().max(200).optional().nullable(),
  vehicleNumber: z.string().max(40).optional().nullable(),
  remarks: z.string().max(400).optional().nullable(),
  status: z.enum(["DRAFT", "FINALIZED"]).default("FINALIZED"),
  items: z.array(itemSchema).min(1, "Add at least one item"),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageChallans");
  if ("error" in auth) return auth.error;

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();
  const type = searchParams.get("type");
  const status = searchParams.get("status");
  const page = Math.max(1, Number(searchParams.get("page") || "1"));
  const limit = Math.min(100, Math.max(10, Number(searchParams.get("limit") || "50")));
  const where = {
    ...(type ? { challanType: type as any } : {}),
    ...(status ? { status: status as any } : {}),
    ...(q
      ? {
          OR: [
            { challanNumber: { contains: q, mode: "insensitive" as const } },
            { partyName: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [total, challans, parties, company, units] = await Promise.all([
    prisma.challan.count({ where }),
    prisma.challan.findMany({
      where,
      include: { items: true },
      orderBy: [{ challanDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.party.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.companySettings.findUnique({ where: { id: "default" } }),
    prisma.measurementUnit.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);

  return NextResponse.json({
    challans: challans.map((c) => ({
      ...c,
      totalQuantity: d(c.totalQuantity).toNumber(),
      totalAmount: d(c.totalAmount).toNumber(),
      items: c.items.map((i) => ({
        ...i,
        quantity: d(i.quantity).toNumber(),
        rate: d(i.rate).toNumber(),
        amount: d(i.amount).toNumber(),
      })),
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    parties,
    company,
    units,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageChallans");
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid challan details" },
      { status: 400 }
    );
  }

  const ipAddress = await getClientIp(req);

  const created = await prisma.$transaction(async (tx) => {
    const challanNumber = await nextChallanNumber(tx);

    let totalQuantity = d(0);
    let totalAmount = d(0);
    const itemsData = parsed.data.items.map((item) => {
      const qty = d(item.quantity);
      const rate = d(item.rate);
      const amt = round2(mul(qty, rate));
      totalQuantity = add(totalQuantity, qty);
      totalAmount = add(totalAmount, amt);
      return {
        itemDescription: item.itemDescription,
        designNumber: item.designNumber || null,
        color: item.color || null,
        size: item.size || null,
        quantity: qty.toFixed(3),
        unit: item.unit,
        rate: toMoneyString(rate),
        amount: toMoneyString(amt),
      };
    });

    const challan = await tx.challan.create({
      data: {
        challanNumber,
        challanType: parsed.data.challanType,
        challanDate: toDbDate(parsed.data.challanDate),
        partyId: parsed.data.partyId || null,
        partyName: parsed.data.partyName,
        partyAddress: parsed.data.partyAddress || null,
        partyMobile: parsed.data.partyMobile || null,
        transportDetails: parsed.data.transportDetails || null,
        vehicleNumber: parsed.data.vehicleNumber || null,
        totalQuantity: totalQuantity.toFixed(3),
        totalAmount: toMoneyString(totalAmount),
        remarks: parsed.data.remarks || null,
        status: parsed.data.status,
        createdById: auth.user.id,
        updatedById: auth.user.id,
        items: { create: itemsData },
      },
      include: { items: true },
    });

    await logAudit(
      {
        userId: auth.user.id,
        action: "CREATE",
        entityType: "Challan",
        entityId: challan.id,
        summary: `Created ${challan.status} challan ${challanNumber} (${challan.challanType}) for ${challan.partyName}`,
        newData: challan,
        ipAddress,
      },
      tx
    );

    return challan;
  });

  return NextResponse.json({ challan: created }, { status: 201 });
}
