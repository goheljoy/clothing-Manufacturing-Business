import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, requireApiAuth } from "@/lib/auth";
import { toDbDate } from "@/lib/date";
import { add, d, mul, round2, toMoneyString } from "@/lib/decimal";
import { prisma } from "@/lib/prisma";

const patchSchema = z.object({
  action: z.enum(["FINALIZE", "CANCEL", "UPDATE_DRAFT"]),
  cancelReason: z.string().trim().min(3).max(250).optional(),
  challanDate: z.string().optional(),
  partyName: z.string().trim().min(2).max(150).optional(),
  partyAddress: z.string().max(300).optional().nullable(),
  partyMobile: z.string().max(30).optional().nullable(),
  transportDetails: z.string().max(200).optional().nullable(),
  vehicleNumber: z.string().max(40).optional().nullable(),
  remarks: z.string().max(400).optional().nullable(),
  items: z
    .array(
      z.object({
        itemDescription: z.string().trim().min(1),
        designNumber: z.string().optional().nullable(),
        color: z.string().optional().nullable(),
        size: z.string().optional().nullable(),
        quantity: z.coerce.number().positive(),
        unit: z.string().min(1),
        rate: z.coerce.number().min(0).default(0),
      })
    )
    .optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(req, "manageChallans");
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid action" }, { status: 400 });
  }

  const ipAddress = await getClientIp(req);

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const ch = await tx.challan.findUnique({ where: { id }, include: { items: true } });
      if (!ch) throw new Error("Challan not found.");

      if (parsed.data.action === "FINALIZE") {
        if (ch.status !== "DRAFT") throw new Error("Only draft challans can be finalized.");
        const fin = await tx.challan.update({
          where: { id },
          data: { status: "FINALIZED", updatedById: auth.user.id },
          include: { items: true },
        });
        await logAudit(
          {
            userId: auth.user.id,
            action: "FINALIZE",
            entityType: "Challan",
            entityId: ch.id,
            summary: `Finalized challan ${ch.challanNumber}`,
            ipAddress,
          },
          tx
        );
        return fin;
      }

      if (parsed.data.action === "CANCEL") {
        if (ch.status === "CANCELLED") throw new Error("Challan is already cancelled.");
        if (!parsed.data.cancelReason) throw new Error("Cancellation reason is required.");
        const can = await tx.challan.update({
          where: { id },
          data: {
            status: "CANCELLED",
            cancelReason: parsed.data.cancelReason,
            cancelledAt: new Date(),
            cancelledById: auth.user.id,
            updatedById: auth.user.id,
          },
          include: { items: true },
        });
        await logAudit(
          {
            userId: auth.user.id,
            action: "CANCEL",
            entityType: "Challan",
            entityId: ch.id,
            summary: `Cancelled challan ${ch.challanNumber}: ${parsed.data.cancelReason}`,
            ipAddress,
          },
          tx
        );
        return can;
      }

      // UPDATE_DRAFT
      if (ch.status !== "DRAFT") {
        throw new Error("Finalized or cancelled challans cannot be edited. Cancel and create a new one if needed.");
      }

      let totalQuantity = d(ch.totalQuantity);
      let totalAmount = d(ch.totalAmount);

      if (parsed.data.items && parsed.data.items.length > 0) {
        totalQuantity = d(0);
        totalAmount = d(0);
        await tx.challanItem.deleteMany({ where: { challanId: ch.id } });
        for (const item of parsed.data.items) {
          const qty = d(item.quantity);
          const rate = d(item.rate);
          const amt = round2(mul(qty, rate));
          totalQuantity = add(totalQuantity, qty);
          totalAmount = add(totalAmount, amt);
          await tx.challanItem.create({
            data: {
              challanId: ch.id,
              itemDescription: item.itemDescription,
              designNumber: item.designNumber || null,
              color: item.color || null,
              size: item.size || null,
              quantity: qty.toFixed(3),
              unit: item.unit,
              rate: toMoneyString(rate),
              amount: toMoneyString(amt),
            },
          });
        }
      }

      return tx.challan.update({
        where: { id },
        data: {
          challanDate: parsed.data.challanDate ? toDbDate(parsed.data.challanDate) : ch.challanDate,
          partyName: parsed.data.partyName ?? ch.partyName,
          partyAddress: parsed.data.partyAddress !== undefined ? parsed.data.partyAddress : ch.partyAddress,
          partyMobile: parsed.data.partyMobile !== undefined ? parsed.data.partyMobile : ch.partyMobile,
          transportDetails:
            parsed.data.transportDetails !== undefined ? parsed.data.transportDetails : ch.transportDetails,
          vehicleNumber:
            parsed.data.vehicleNumber !== undefined ? parsed.data.vehicleNumber : ch.vehicleNumber,
          remarks: parsed.data.remarks !== undefined ? parsed.data.remarks : ch.remarks,
          totalQuantity: totalQuantity.toFixed(3),
          totalAmount: toMoneyString(totalAmount),
          updatedById: auth.user.id,
        },
        include: { items: true },
      });
    });

    return NextResponse.json({ challan: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update challan" },
      { status: 400 }
    );
  }
}
