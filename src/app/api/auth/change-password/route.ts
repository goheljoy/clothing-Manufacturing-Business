import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getClientIp,
  hashPassword,
  hashSessionToken,
  requireApiAuth,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { isSupabaseConfigured, upsertSupabaseAuthUser } from "@/lib/supabase";

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input." },
      { status: 400 }
    );
  }

  const dbUser = await prisma.user.findUnique({ where: { id: auth.user.id } });
  if (!dbUser || !verifyPassword(parsed.data.currentPassword, dbUser.passwordHash)) {
    return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });
  }

  const cookieStore = await cookies();
  const currentRawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const currentTokenHash = currentRawToken ? hashSessionToken(currentRawToken) : "";

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: dbUser.id },
      data: { passwordHash: hashPassword(parsed.data.newPassword) },
    });
    // Revoke other active sessions for safety
    await tx.session.deleteMany({
      where: {
        userId: dbUser.id,
        tokenHash: { not: currentTokenHash },
      },
    });
  });

  if (isSupabaseConfigured()) {
    await upsertSupabaseAuthUser(dbUser.userId, parsed.data.newPassword, dbUser.role).catch(
      () => {}
    );
  }

  const ipAddress = await getClientIp(req);
  await logAudit({
    userId: dbUser.id,
    action: "PASSWORD_CHANGE",
    entityType: "User",
    entityId: dbUser.id,
    summary: `User '${dbUser.userId}' changed their password`,
    ipAddress,
  });

  return NextResponse.json({ success: true });
}
