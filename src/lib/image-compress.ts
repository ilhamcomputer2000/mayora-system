/**
 * Kompresi gambar client-side ke WebP menggunakan HTML5 Canvas sebelum upload.
 * - Batas keras server: 1 MB (1024 * 1024 bytes)
 * - Target kompresi ideal: < 100 KB dengan resolusi tetap tajam (tidak buram)
 */

const HARD_MAX_BYTES = 1024 * 1024; // 1 MB
const TARGET_MAX_BYTES = 100 * 1024; // 100 KB
const ALLOWED_INPUT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const COMPRESSION_STEPS: { maxDim: number; qualities: number[] }[] = [
  { maxDim: 1280, qualities: [0.84, 0.76, 0.68, 0.6] },
  { maxDim: 1080, qualities: [0.78, 0.7, 0.62, 0.54] },
  { maxDim: 900, qualities: [0.72, 0.64, 0.56, 0.48] },
  { maxDim: 760, qualities: [0.64, 0.56, 0.48] },
];

export interface CompressedImage {
  blob: Blob;
  contentType: "image/webp" | "image/jpeg";
  extension: "webp" | "jpg";
  size: number;
  originalSize: number;
  width: number;
  height: number;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Gagal membaca file gambar. Pastikan file tidak rusak."));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: "image/webp" | "image/jpeg",
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function renderScaledCanvas(
  img: HTMLImageElement,
  maxDim: number
): { canvas: HTMLCanvasElement; width: number; height: number } {
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (width > maxDim || height > maxDim) {
    const scale = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Browser tidak mendukung pemrosesan gambar.");
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);

  return { canvas, width, height };
}

export async function compressImageForUpload(file: File): Promise<CompressedImage> {
  if (!ALLOWED_INPUT_TYPES.has(file.type)) {
    throw new Error("Format gambar tidak didukung. Gunakan JPEG, PNG, atau WebP.");
  }

  const img = await loadImage(file);
  let bestCandidate: CompressedImage | null = null;

  // Prioritas utama: WebP tajam dengan target < 100 KB
  for (const step of COMPRESSION_STEPS) {
    const { canvas, width, height } = renderScaledCanvas(img, step.maxDim);

    for (const quality of step.qualities) {
      const webpBlob = await canvasToBlob(canvas, "image/webp", quality);
      if (!webpBlob || webpBlob.type !== "image/webp") {
        // Browser tidak mendukung encoding WebP, hentikan loop WebP
        break;
      }

      const candidate: CompressedImage = {
        blob: webpBlob,
        contentType: "image/webp",
        extension: "webp",
        size: webpBlob.size,
        originalSize: file.size,
        width,
        height,
      };

      if (!bestCandidate || candidate.size < bestCandidate.size) {
        bestCandidate = candidate;
      }

      if (candidate.size <= TARGET_MAX_BYTES) {
        return candidate;
      }
    }
  }

  // Fallback JPEG jika WebP tidak didukung atau masih belum berhasil
  if (!bestCandidate || bestCandidate.size > HARD_MAX_BYTES) {
    for (const step of COMPRESSION_STEPS) {
      const { canvas, width, height } = renderScaledCanvas(img, step.maxDim);
      for (const quality of step.qualities) {
        const jpegBlob = await canvasToBlob(canvas, "image/jpeg", quality);
        if (!jpegBlob) continue;

        const candidate: CompressedImage = {
          blob: jpegBlob,
          contentType: "image/jpeg",
          extension: "jpg",
          size: jpegBlob.size,
          originalSize: file.size,
          width,
          height,
        };

        if (!bestCandidate || candidate.size < bestCandidate.size) {
          bestCandidate = candidate;
        }

        if (candidate.size <= TARGET_MAX_BYTES) {
          return candidate;
        }
      }
    }
  }

  // Jika gambar sangat detail (> 100 KB) tapi masih <= 1 MB, tetap lolos dengan kualitas terbaik
  if (bestCandidate && bestCandidate.size <= HARD_MAX_BYTES) {
    return bestCandidate;
  }

  throw new Error(
    "Ukuran gambar masih melebihi 1 MB setelah kompresi. Gunakan foto lain yang lebih sederhana."
  );
}
