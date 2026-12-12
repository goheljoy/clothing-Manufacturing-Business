import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "./prisma";
import { hasPermission, normalizePermissions, PermissionKey, UserPermissions } from "./permissions";

export const SESSION_COOKIE_NAME = "vastra_erp_session";
const SESSION_DURATION_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILED_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export interface AuthUser {
  id: string;
  userId: string;
  name: string;
  mobile: string | null;
  role: "ADMIN" | "STAFF";
  permissions: UserPermissions;
  language: "en" | "hi" | "gu";
  theme: "light" | "dark";
  isActive: boolean;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, original);
}

export function hashSessionToken(token: string): string {
  const secret = process.env.SESSION_SECRET || "dev-vastra-erp-secret-change-in-prod";
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

export async function getClientIp(req?: NextRequest): Promise<string> {
  if (req) {
    const fwd = req.headers.get("x-forwarded-for");
    if (fwd) return fwd.split(",")[0].trim();
    const real = req.headers.get("x-real-ip");
    if (real) return real.trim();
  } else {
    const hdrs = await headers();
    const fwd = hdrs.get("x-forwarded-for");
    if (fwd) return fwd.split(",")[0].trim();
    const real = hdrs.get("x-real-ip");
    if (real) return real.trim();
  }
  return "127.0.0.1";
}

export async function checkLoginRateLimit(
  loginUserId: string,
  ipAddress: string
): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
  const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS);

  // Find the latest successful login so we only count consecutive failures after it
  const lastSuccess = await prisma.loginAttempt.findFirst({
    where: {
      OR: [{ loginUserId }, { ipAddress }],
      success: true,
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
  });

  const countSince = lastSuccess ? lastSuccess.createdAt : since;

  const recentFailures = await prisma.loginAttempt.findMany({
    where: {
      OR: [{ loginUserId }, { ipAddress }],
      success: false,
      createdAt: { gt: countSince },
    },
    orderBy: { createdAt: "desc" },
    take: MAX_FAILED_ATTEMPTS,
  });

  if (recentFailures.length >= MAX_FAILED_ATTEMPTS) {
    const oldestInBatch = recentFailures[recentFailures.length - 1];
    const unlockAt = oldestInBatch.createdAt.getTime() + RATE_LIMIT_WINDOW_MS;
    const remainingMs = unlockAt - Date.now();
    if (remainingMs > 0) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(remainingMs / 1000),
      };
    }
  }

  return { allowed: true };
}

export async function createSessionForUser(
  userId: string,
  ipAddress: string,
  userAgent: string | null
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await prisma.session.create({
    data: {
      tokenHash,
      userId,
      ipAddress,
      userAgent: userAgent?.slice(0, 300) ?? null,
      expiresAt,
    },
  });

  return { rawToken, expiresAt };
}

export async function getSessionUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!session || !session.user || !session.user.isActive || session.user.role !== "ADMIN") {
    return null;
  }

  if (session.expiresAt.getTime() < Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  // Sliding refresh if last activity > 10 minutes ago
  if (Date.now() - session.lastActivityAt.getTime() > 10 * 60 * 1000) {
    await prisma.session
      .update({
        where: { id: session.id },
        data: {
          lastActivityAt: new Date(),
          expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
        },
      })
      .catch(() => {});
  }

  return {
    id: session.user.id,
    userId: session.user.userId,
    name: session.user.name,
    mobile: session.user.mobile,
    role: session.user.role,
    permissions: normalizePermissions(session.user.role, session.user.permissions),
    language: session.user.language,
    theme: session.user.theme,
    isActive: session.user.isActive,
  };
}

export function verifyCsrfOrigin(req: NextRequest): boolean {
  const method = req.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;

  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || !host) return true; // Same-origin curl/server calls without Origin header

  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

export async function requireApiAuth(
  req: NextRequest,
  requiredPermission?: PermissionKey
): Promise<{ user: AuthUser } | { error: NextResponse }> {
  if (!verifyCsrfOrigin(req)) {
    return {
      error: NextResponse.json({ error: "Invalid request origin (CSRF check failed)" }, { status: 403 }),
    };
  }

  const user = await getSessionUser();
  if (!user) {
    return {
      error: NextResponse.json({ error: "Unauthorized. Please sign in." }, { status: 401 }),
    };
  }

  if (requiredPermission && !hasPermission(user, requiredPermission)) {
    return {
      error: NextResponse.json(
        { error: `Permission denied: ${requiredPermission} is required.` },
        { status: 403 }
      ),
    };
  }

  return { user };
}

export function getSessionCookieOptions(expiresAt: Date) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.COOKIE_SECURE === "true" || (process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false"),
    path: "/",
    expires: expiresAt,
  };
}
