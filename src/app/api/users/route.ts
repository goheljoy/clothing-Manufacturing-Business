import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp, hashPassword, requireApiAuth } from "@/lib/auth";
import { normalizePermissions } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { isSupabaseConfigured, upsertSupabaseAuthUser } from "@/lib/supabase";

const updateUserSchema = z.object({
  targetUserId: z.string().min(1),
  name: z.string().trim().min(2).max(100).optional(),
  mobile: z.string().max(30).nullable().optional(),
  isActive: z.boolean().optional(),
  permissions: z.record(z.boolean()).optional(),
  resetPassword: z.string().min(8).max(128).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageUsers");
  if ("error" in auth) return auth.error;

  const users = await prisma.user.findMany({
    where: { role: "ADMIN" },
    select: {
      id: true,
      userId: true,
      name: true,
      mobile: true,
      role: true,
      permissions: true,
      language: true,
      theme: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({
    users: users.map((u) => ({
      ...u,
      permissions: normalizePermissions(u.role, u.permissions),
    })),
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiAuth(req, "manageUsers");
  if ("error" in auth) return auth.error;

  if (auth.user.role !== "ADMIN") {
    return NextResponse.json(
      { error: "Only the Administrator can modify user permissions or reset passwords." },
      { status: 403 }
    );
  }

  const body = await req.json();
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid user update input" },
      { status: 400 }
    );
  }

  const target = await prisma.user.findUnique({ where: { id: parsed.data.targetUserId } });
  if (!target || target.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin user not found" }, { status: 404 });
  }

  const ipAddress = await getClientIp(req);

  const updated = await prisma.$transaction(async (tx) => {
    const data: Record<string, unknown> = {};
    if (parsed.data.name) data.name = parsed.data.name;
    if (parsed.data.mobile !== undefined) data.mobile = parsed.data.mobile;

    // Prevent disabling own Admin account
    if (parsed.data.isActive !== undefined && target.id !== auth.user.id) {
      data.isActive = parsed.data.isActive;
    }

    if (parsed.data.permissions && target.role === "STAFF") {
      data.permissions = normalizePermissions("STAFF", parsed.data.permissions);
    }

    if (parsed.data.resetPassword) {
      data.passwordHash = hashPassword(parsed.data.resetPassword);
      // Invalidate target user's existing sessions on password reset
      await tx.session.deleteMany({ where: { userId: target.id } });
    }

    const res = await tx.user.update({
      where: { id: target.id },
      data,
      select: {
        id: true,
        userId: true,
        name: true,
        mobile: true,
        role: true,
        permissions: true,
        isActive: true,
      },
    });

    if (parsed.data.resetPassword && isSupabaseConfigured()) {
      await upsertSupabaseAuthUser(
        target.userId,
        parsed.data.resetPassword,
        target.role
      ).catch(() => {});
    }

    await logAudit(
      {
        userId: auth.user.id,
        action: parsed.data.resetPassword ? "ADMIN_PASSWORD_RESET" : "UPDATE_USER",
        entityType: "User",
        entityId: target.id,
        summary: parsed.data.resetPassword
          ? `Administrator reset password for user '${target.userId}'`
          : `Administrator updated profile/permissions for user '${target.userId}'`,
        ipAddress,
      },
      tx
    );

    return res;
  });

  return NextResponse.json({ user: updated });
}
