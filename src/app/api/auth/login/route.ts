import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  checkLoginRateLimit,
  createSessionForUser,
  getClientIp,
  getSessionCookieOptions,
  verifyCsrfOrigin,
  verifyPassword,
} from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { maybeRunDailyAutoBackup } from "@/lib/backup";
import { prisma } from "@/lib/prisma";
import {
  isSupabaseConfigured,
  signInWithSupabaseAuth,
  upsertSupabaseAuthUser,
} from "@/lib/supabase";

const loginSchema = z.object({
  userId: z.string().trim().min(1, "User ID is required").max(50),
  password: z.string().min(1, "Password is required").max(128),
});

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const ipAddress = await getClientIp(req);
  const userAgent = req.headers.get("user-agent");

  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid credentials format." },
        { status: 400 }
      );
    }

    const loginUserId = parsed.data.userId.toLowerCase();

    const rateCheck = await checkLoginRateLimit(loginUserId, ipAddress);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Too many failed login attempts. Please try again in ${Math.ceil(
            (rateCheck.retryAfterSeconds ?? 60) / 60
          )} minute(s).`,
        },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { userId: loginUserId },
    });

    if (user && user.role !== "ADMIN") {
      await prisma.loginAttempt.create({
        data: {
          loginUserId,
          ipAddress,
          success: false,
          reason: "ADMIN_ONLY_ACCESS",
        },
      });
      return NextResponse.json(
        { error: "Access restricted to Administrator only." },
        { status: 403 }
      );
    }

    let authenticated = false;
    if (user && user.isActive) {
      if (isSupabaseConfigured()) {
        const sbLogin = await signInWithSupabaseAuth(loginUserId, parsed.data.password);
        if (sbLogin.ok) {
          authenticated = true;
        } else if (verifyPassword(parsed.data.password, user.passwordHash)) {
          // First-time seamless migration of existing local user into Supabase Auth
          await upsertSupabaseAuthUser(loginUserId, parsed.data.password, user.role).catch(
            () => {}
          );
          authenticated = true;
        }
      } else {
        authenticated = verifyPassword(parsed.data.password, user.passwordHash);
      }
    }

    if (!user || !user.isActive || !authenticated) {
      await prisma.loginAttempt.create({
        data: {
          loginUserId,
          ipAddress,
          success: false,
          reason: !user ? "USER_NOT_FOUND" : !user.isActive ? "USER_INACTIVE" : "INVALID_PASSWORD",
        },
      });
      await logAudit({
        userId: user?.id ?? null,
        action: "LOGIN_FAILED",
        entityType: "User",
        entityId: user?.id ?? null,
        summary: `Failed login attempt for userId '${loginUserId}' from ${ipAddress}`,
        ipAddress,
      });

      return NextResponse.json(
        { error: "Invalid User ID or Password." },
        { status: 401 }
      );
    }

    await prisma.loginAttempt.create({
      data: {
        loginUserId,
        ipAddress,
        success: true,
      },
    });

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const { rawToken, expiresAt } = await createSessionForUser(user.id, ipAddress, userAgent);

    await logAudit({
      userId: user.id,
      action: "LOGIN",
      entityType: "User",
      entityId: user.id,
      summary: `User '${user.userId}' signed in successfully`,
      ipAddress,
    });

    // Trigger daily auto backup check in background
    void maybeRunDailyAutoBackup();

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        userId: user.userId,
        name: user.name,
        role: user.role,
      },
    });
    response.cookies.set({
      ...getSessionCookieOptions(expiresAt),
      value: rawToken,
    });
    return response;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "Internal server error during login." }, { status: 500 });
  }
}
