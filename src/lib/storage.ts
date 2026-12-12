import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { FileCategory } from "@prisma/client";
import { prisma } from "./prisma";
import {
  downloadFromSupabaseStorage,
  isSupabaseStorageConfigured,
  uploadToSupabaseStorage,
} from "./supabase";

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "application/pdf",
]);

const MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

export function getFilesBucketName(): string {
  return process.env.SUPABASE_FILES_BUCKET || "erp-files";
}

export function getBackupsBucketName(): string {
  return process.env.SUPABASE_BACKUPS_BUCKET || "erp-backups";
}

export function getStorageRoot(): string {
  const configured = process.env.STORAGE_DIR || "./storage";
  return path.resolve(process.cwd(), configured);
}

export function getUploadsDir(): string {
  return path.join(getStorageRoot(), "uploads");
}

export function getBackupsDir(): string {
  const configured = process.env.BACKUP_DIR;
  if (configured) return path.resolve(process.cwd(), configured);
  return path.join(getStorageRoot(), "backups");
}

export async function saveUploadedFile(
  file: File,
  category: FileCategory,
  uploadedById?: string | null
) {
  const maxMb = Number(process.env.MAX_UPLOAD_MB || "5");
  if (file.size <= 0) {
    throw new Error("Empty file cannot be uploaded.");
  }
  if (file.size > maxMb * 1024 * 1024) {
    throw new Error(`File exceeds maximum allowed size of ${maxMb} MB.`);
  }
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error("Unsupported file type. Allowed: PNG, JPG, WEBP, PDF.");
  }

  const ext = MIME_TO_EXT[file.type] || ".bin";
  const storedName = `${category.toLowerCase()}/${Date.now()}-${crypto
    .randomBytes(12)
    .toString("hex")}${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  if (isSupabaseStorageConfigured()) {
    await uploadToSupabaseStorage(getFilesBucketName(), storedName, buffer, file.type);
  } else {
    const uploadsDir = getUploadsDir();
    const flatName = path.basename(storedName);
    await fs.mkdir(uploadsDir, { recursive: true });
    await fs.writeFile(path.join(uploadsDir, flatName), buffer);
  }

  return prisma.fileAttachment.create({
    data: {
      originalName: path.basename(file.name).slice(0, 200),
      storedName: isSupabaseStorageConfigured() ? storedName : path.basename(storedName),
      mimeType: file.type,
      sizeBytes: file.size,
      category,
      uploadedById: uploadedById ?? null,
    },
  });
}

export async function readStoredFile(fileId: string) {
  const meta = await prisma.fileAttachment.findUnique({ where: { id: fileId } });
  if (!meta) return null;

  if (isSupabaseStorageConfigured()) {
    const data = await downloadFromSupabaseStorage(getFilesBucketName(), meta.storedName);
    if (!data) return null;
    return { meta, data };
  }

  const uploadsDir = getUploadsDir();
  const resolved = path.resolve(uploadsDir, path.basename(meta.storedName));
  if (!resolved.startsWith(uploadsDir)) {
    throw new Error("Invalid file path.");
  }

  const data = await fs.readFile(resolved);
  return { meta, data };
}
