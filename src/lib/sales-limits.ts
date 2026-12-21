export interface SalesLimitRow {
  sales_user_id: string;
  full_name: string;
  email: string | null;
  is_active: boolean;
  limit_amount: number;
  notes: string | null;
  limit_updated_at: string | null;
}

export interface SalesLimitSummary {
  limit_amount: number;
  notes: string | null;
  updated_at: string | null;
}

export function isMissingSalesLimitsTableError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  const msg = (err.message ?? "").toLowerCase();
  return (
    msg.includes("sales_limits") &&
    (msg.includes("does not exist") || msg.includes("not found"))
  );
}
