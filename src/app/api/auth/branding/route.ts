import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const company = await prisma.companySettings
    .findUnique({
      where: { id: "default" },
      select: { companyName: true, logoFileId: true },
    })
    .catch(() => null);

  return NextResponse.json({
    companyName: company?.companyName || "Siddhi Vinayak Creation",
    logoFileId: company?.logoFileId || null,
  });
}
