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
  } catch (err) {
    console.error("Health check DB error:", err);
    const code = (err as { code?: string })?.code || "DB_ERROR";
    return NextResponse.json({ status: "error", code }, { status: 500 });
  }
}
