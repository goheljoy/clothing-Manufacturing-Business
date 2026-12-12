import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  language: z.enum(["en", "hi", "gu"]).optional(),
  theme: z.enum(["light", "dark"]).optional(),
});

export async function PATCH(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if ("error" in auth) return auth.error;

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid preferences" }, { status: 400 });
  }

  await prisma.user.update({
    where: { id: auth.user.id },
    data: {
      ...(parsed.data.language ? { language: parsed.data.language } : {}),
      ...(parsed.data.theme ? { theme: parsed.data.theme } : {}),
    },
  });

  return NextResponse.json({ success: true });
}
