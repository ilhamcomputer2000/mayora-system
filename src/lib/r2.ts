import "server-only";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "node:crypto";
import { getCurrentYearMonthWIB } from "@/lib/date";

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string | null;
}

export function isR2Configured(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET_NAME
  );
}

function getR2Config(): R2Config {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucketName = process.env.R2_BUCKET_NAME;
  const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.trim() || null;

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
    throw new Error(
      "Konfigurasi Cloudflare R2 belum lengkap. Periksa R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, dan R2_BUCKET_NAME."
    );
  }

  return { accountId, accessKeyId, secretAccessKey, bucketName, publicBaseUrl };
}

let cachedClient: S3Client | null = null;
let cachedEndpoint: string | null = null;

function getR2Client(config: R2Config): S3Client {
  const endpoint = `https://${config.accountId}.r2.cloudflarestorage.com`;
  if (!cachedClient || cachedEndpoint !== endpoint) {
    cachedClient = new S3Client({
      region: "auto",
      endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
    cachedEndpoint = endpoint;
  }
  return cachedClient;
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

export function getPublicObjectUrl(objectKey: string): string | null {
  const base = process.env.R2_PUBLIC_BASE_URL?.trim();
  if (!base) return null;
  return `${base.replace(/\/+$/, "")}/${objectKey.replace(/^\/+/, "")}`;
}

export async function createPresignedUploadUrl(params: {
  objectKey: string;
  contentType: string;
  fileSize: number;
  expiresInSeconds?: number;
}): Promise<{ uploadUrl: string; publicUrl: string | null }> {
  const config = getR2Config();
  const client = getR2Client(config);

  const command = new PutObjectCommand({
    Bucket: config.bucketName,
    Key: params.objectKey,
    ContentType: params.contentType,
    ContentLength: params.fileSize,
    CacheControl: "public, max-age=31536000, immutable",
  });

  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: params.expiresInSeconds ?? 180,
  });

  return {
    uploadUrl,
    publicUrl: getPublicObjectUrl(params.objectKey),
  };
}

export async function createPresignedViewUrl(
  objectKey: string,
  expiresInSeconds = 600
): Promise<string> {
  const publicUrl = getPublicObjectUrl(objectKey);
  if (publicUrl) return publicUrl;

  const config = getR2Config();
  const client = getR2Client(config);

  const command = new GetObjectCommand({
    Bucket: config.bucketName,
    Key: objectKey,
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

export async function deleteR2Object(objectKey: string): Promise<void> {
  if (!isR2Configured()) return;
  const config = getR2Config();
  const client = getR2Client(config);

  await client.send(
    new DeleteObjectCommand({
      Bucket: config.bucketName,
      Key: objectKey,
    })
  );
}
