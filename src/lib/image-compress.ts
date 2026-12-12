"use client";

/**
 * Compresses image files (PNG/JPG/WEBP) client-side before upload to stay well within
 * Supabase Free 1 GB Storage & 5 GB monthly egress limits.
 * Non-image files (e.g. PDF) are returned unchanged.
 */
export async function compressImageIfNeeded(
  file: File,
  maxDimension = 1600,
  quality = 0.78
): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 180 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width >= height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      const targetMime = file.type === "image/png" ? "image/webp" : "image/jpeg";
      const ext = targetMime === "image/webp" ? ".webp" : ".jpg";

      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, "");
          resolve(new File([blob], `${baseName}${ext}`, { type: targetMime }));
        },
        targetMime,
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}
