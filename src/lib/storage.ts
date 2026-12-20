import "server-only";
import crypto from "node:crypto";
import { getCurrentYearMonthWIB } from "@/lib/date";
import { createAdminClient } from "@/lib/supabase/admin";

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const STORAGE_BUCKET =
  process.env.SUPABASE_STORAGE_BUCKET?.trim() || "media";

export function isStorageConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export function buildObjectKey(
  purpose: "product" | "attachment",
  contentType: string
): string {
  const ext = MIME_TO_EXT[contentType];
  if (!ext) {
    throw new Error("Tipe MIME gambar tidak didukung.");
  }
  const id = crypto.randomUUID();
  if (purpose === "product") {
    return `products/${id}.${ext}`;
  }
  const ym = getCurrentYearMonthWIB();
  return `attachments/${ym}/${id}.${ext}`;
}

export async function createSignedMediaUploadUrl(
  objectKey: string
): Promise<{ uploadUrl: string; publicUrl: string | null }> {
  const adminClient = createAdminClient();
  const { data, error } = await adminClient.storage
    .from(STORAGE_BUCKET)
    .createSignedUploadUrl(objectKey, { upsert: false });

  if (error || !data?.signedUrl) {
    throw new Error(error?.message ?? "Gagal membuat URL unggah Supabase Storage.");
  }

  // Bucket bersifat privat; tampilan gambar melalui /api/uploads/view?key=...
  return {
    uploadUrl: data.signedUrl,
    publicUrl: null,
  };
}

export async function createSignedMediaViewUrl(
  objectKey: string,
  expiresInSeconds = 600
): Promise<string> {
  const adminClient = createAdminClient();
  const { data, error } = await adminClient.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(objectKey, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(error?.message ?? "Gagal membuat URL akses gambar.");
  }

  return data.signedUrl;
}

export async function deleteMediaObject(objectKey: string): Promise<void> {
  if (!isStorageConfigured()) return;
  const adminClient = createAdminClient();
  const { error } = await adminClient.storage
    .from(STORAGE_BUCKET)
    .remove([objectKey]);

  if (error) {
    throw new Error(error.message);
  }
}

export async function deleteMediaObjects(objectKeys: string[]): Promise<void> {
  if (!isStorageConfigured()) return;
  const uniqueKeys = Array.from(
    new Set(objectKeys.map((k) => k.trim()).filter(Boolean))
  );
  if (uniqueKeys.length === 0) return;

  const adminClient = createAdminClient();
  const { error } = await adminClient.storage
    .from(STORAGE_BUCKET)
    .remove(uniqueKeys);

  if (error) {
    throw new Error(error.message);
  }
}
