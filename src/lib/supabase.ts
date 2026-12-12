/**
 * Server-only lightweight Supabase integration (Auth + Storage) using standard fetch.
 * Keeps bundle size minimal for zero-cost serverless tiers and never exposes secrets to the browser.
 */

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL &&
      process.env.SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export function isSupabaseStorageConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function getSupabaseBaseUrl(): string {
  const url = process.env.SUPABASE_URL || "";
  return url.replace(/\/+$/, "");
}

function getServiceHeaders(serviceKey: string, extra?: Record<string, string>): Record<string, string> {
  // Supabase's modern sb_secret_... keys must be sent in `apikey` only (never in Authorization: Bearer)
  if (serviceKey.startsWith("sb_secret_")) {
    return { apikey: serviceKey, ...(extra ?? {}) };
  }
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    ...(extra ?? {}),
  };
}

export function userIdToSupabaseEmail(userId: string): string {
  const domain = process.env.SUPABASE_AUTH_EMAIL_DOMAIN || "siddhivinayak.erp.local";
  return `${userId.trim().toLowerCase()}@${domain}`;
}

export async function signInWithSupabaseAuth(
  userId: string,
  password: string
): Promise<{ ok: boolean; supabaseUserId?: string; error?: string }> {
  const baseUrl = getSupabaseBaseUrl();
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!baseUrl || !anonKey) {
    return { ok: false, error: "Supabase Auth is not configured." };
  }

  const email = userIdToSupabaseEmail(userId);
  const res = await fetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return { ok: false, error: data.error_description || data.msg || "Invalid credentials" };
  }

  const data = await res.json();
  return { ok: true, supabaseUserId: data.user?.id };
}

export async function upsertSupabaseAuthUser(
  userId: string,
  password: string,
  role: "ADMIN" | "STAFF"
): Promise<{ ok: boolean; error?: string }> {
  const baseUrl = getSupabaseBaseUrl();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !serviceKey) return { ok: false, error: "Service key missing" };

  const email = userIdToSupabaseEmail(userId);

  // Look up existing user by email via admin list endpoint
  const listRes = await fetch(
    `${baseUrl}/auth/v1/admin/users?page=1&per_page=50`,
    {
      headers: getServiceHeaders(serviceKey),
    }
  );

  if (listRes.ok) {
    const listData = await listRes.json();
    const existing = (listData.users || []).find(
      (u: { email?: string }) => u.email?.toLowerCase() === email.toLowerCase()
    );
    if (existing) {
      const updRes = await fetch(`${baseUrl}/auth/v1/admin/users/${existing.id}`, {
        method: "PUT",
        headers: getServiceHeaders(serviceKey, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          password,
          email_confirm: true,
          app_metadata: { erp_user_id: userId, role },
        }),
      });
      return updRes.ok
        ? { ok: true }
        : { ok: false, error: `Failed updating Supabase user (${updRes.status})` };
    }
  }

  const createRes = await fetch(`${baseUrl}/auth/v1/admin/users`, {
    method: "POST",
    headers: getServiceHeaders(serviceKey, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      app_metadata: { erp_user_id: userId, role },
    }),
  });

  return createRes.ok
    ? { ok: true }
    : { ok: false, error: `Failed creating Supabase user (${createRes.status})` };
}

async function ensureSupabaseBucket(
  baseUrl: string,
  serviceKey: string,
  bucket: string
): Promise<void> {
  await fetch(`${baseUrl}/storage/v1/bucket`, {
    method: "POST",
    headers: getServiceHeaders(serviceKey, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      id: bucket,
      name: bucket,
      public: false,
    }),
  }).catch(() => {});
}

export async function uploadToSupabaseStorage(
  bucket: string,
  objectPath: string,
  data: Buffer | Uint8Array | string,
  contentType: string
): Promise<void> {
  const baseUrl = getSupabaseBaseUrl();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !serviceKey) {
    throw new Error("Supabase Storage credentials not configured.");
  }

  const cleanPath = objectPath.replace(/^\/+/, "");
  const bodyBuffer =
    typeof data === "string"
      ? Buffer.from(data, "utf8")
      : Buffer.from(data);

  const doUpload = () =>
    fetch(`${baseUrl}/storage/v1/object/${bucket}/${cleanPath}`, {
      method: "POST",
      headers: getServiceHeaders(serviceKey, {
        "Content-Type": contentType,
        "x-upsert": "true",
      }),
      body: bodyBuffer,
    });

  let res = await doUpload();
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (errText.includes("NoSuchBucket") || errText.includes("Bucket not found")) {
      await ensureSupabaseBucket(baseUrl, serviceKey, bucket);
      res = await doUpload();
      if (res.ok) return;
      const retryErr = await res.text().catch(() => "");
      throw new Error(`Supabase Storage upload failed (${res.status}): ${retryErr}`);
    }
    throw new Error(`Supabase Storage upload failed (${res.status}): ${errText}`);
  }
}

export async function downloadFromSupabaseStorage(
  bucket: string,
  objectPath: string
): Promise<Buffer | null> {
  const baseUrl = getSupabaseBaseUrl();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !serviceKey) return null;

  const cleanPath = objectPath.replace(/^\/+/, "");
  const res = await fetch(`${baseUrl}/storage/v1/object/${bucket}/${cleanPath}`, {
    headers: getServiceHeaders(serviceKey),
  });

  if (!res.ok) return null;
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

export async function deleteFromSupabaseStorage(
  bucket: string,
  objectPath: string
): Promise<void> {
  const baseUrl = getSupabaseBaseUrl();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !serviceKey) return;

  const cleanPath = objectPath.replace(/^\/+/, "");
  await fetch(`${baseUrl}/storage/v1/object/${bucket}/${cleanPath}`, {
    method: "DELETE",
    headers: getServiceHeaders(serviceKey),
  }).catch(() => {});
}
