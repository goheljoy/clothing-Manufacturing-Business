import { FileCategory } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { saveUploadedFile } from "@/lib/storage";

export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req);
  if ("error" in auth) return auth.error;

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const categoryRaw = String(formData.get("category") || "OTHER").toUpperCase();
    const validCategories: FileCategory[] = ["LOGO", "BILL", "RECEIPT", "INVOICE", "OTHER"];
    const category: FileCategory = validCategories.includes(categoryRaw as FileCategory)
      ? (categoryRaw as FileCategory)
      : "OTHER";

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided." }, { status: 400 });
    }

    const saved = await saveUploadedFile(file, category, auth.user.id);
    return NextResponse.json({
      file: {
        id: saved.id,
        originalName: saved.originalName,
        mimeType: saved.mimeType,
        sizeBytes: saved.sizeBytes,
        url: `/api/files/${saved.id}`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed" },
      { status: 400 }
    );
  }
}
