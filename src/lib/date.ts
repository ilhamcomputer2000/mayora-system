export const APP_TIMEZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE || "Asia/Jakarta";

/**
 * Mengembalikan tanggal hari ini dalam format YYYY-MM-DD sesuai timezone WIB (Asia/Jakarta).
 */
export function getTodayWIB(): string {
  return toDateWIB(new Date().toISOString());
}

/**
 * Mengonversi ISO timestamp menjadi tanggal YYYY-MM-DD sesuai timezone WIB (Asia/Jakarta).
 */
export function toDateWIB(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(dt);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function addDaysWIB(dateStr: string, offsetDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays, 12, 0, 0));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getCurrentYearMonthWIB(): string {
  return getTodayWIB().slice(0, 7);
}

/**
 * Format YYYY-MM-DD menjadi "19 Des 2026"
 */
export function formatDateID(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}

/**
 * Format ISO timestamp menjadi "19 Des 2026, 08:15 WIB"
 */
export function formatDateTimeWIB(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dt);
  return `${formatted.replace(".", ":")} WIB`;
}

export function formatTimeWIB(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dt);
  return `${formatted.replace(".", ":")} WIB`;
}

/**
 * Format timestamp terakhir aktif menjadi teks relatif Bahasa Indonesia,
 * contoh: "baru saja", "3 menit lalu", "2 jam lalu", "4 hari lalu", atau "12 Des 2026, 14:30".
 */
export function formatLastSeenID(
  iso: string | null | undefined,
  nowMs: number = Date.now()
): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  const ts = dt.getTime();
  if (Number.isNaN(ts)) return null;

  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return "baru saja";

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;

  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;

  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;

  const datePart = formatDateID(toDateWIB(iso));
  const timePart = formatTimeWIB(iso).replace(" WIB", "");
  return `${datePart}, ${timePart}`;
}
