import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * Lightweight keep-alive endpoint to prevent Supabase Free Tier 7-day inactivity pause.
 * Exposes zero business or user data.
 */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", timestamp: new Date().toISOString() });
  } catch {
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
