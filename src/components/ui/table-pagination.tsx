"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatNumber } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export type PageSize = 5 | 10 | 50 | 100 | "all";

export const PAGE_SIZE_OPTIONS: { value: PageSize; label: string }[] = [
  { value: 5, label: "5" },
  { value: 10, label: "10" },
  { value: 50, label: "50" },
  { value: 100, label: "100" },
  { value: "all", label: "Semua" },
];

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: PageSize
): {
  pageItems: T[];
  safePage: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
} {
  const total = items.length;
  if (total === 0) {
    return {
      pageItems: [],
      safePage: 1,
      totalPages: 1,
      startIndex: 0,
      endIndex: 0,
    };
  }

  if (pageSize === "all") {
    return {
      pageItems: items,
      safePage: 1,
      totalPages: 1,
      startIndex: 1,
      endIndex: total,
    };
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const offset = (safePage - 1) * pageSize;
  const pageItems = items.slice(offset, offset + pageSize);

  return {
    pageItems,
    safePage,
    totalPages,
    startIndex: offset + 1,
    endIndex: offset + pageItems.length,
  };
}

export function TablePagination({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  itemLabel = "data",
}: {
  totalItems: number;
  page: number;
  pageSize: PageSize;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: PageSize) => void;
  itemLabel?: string;
}) {
  const totalPages =
    pageSize === "all" ? 1 : Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start =
    totalItems === 0 ? 0 : pageSize === "all" ? 1 : (safePage - 1) * pageSize + 1;
  const end =
    totalItems === 0
      ? 0
      : pageSize === "all"
        ? totalItems
        : Math.min(safePage * pageSize, totalItems);

  return (
    <div className="flex flex-col gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569]">
        <label className="inline-flex items-center gap-2">
          <span>Baris per halaman</span>
          <select
            value={String(pageSize)}
            onChange={(e) => {
              const raw = e.target.value;
              onPageSizeChange(raw === "all" ? "all" : (Number(raw) as PageSize));
              onPageChange(1);
            }}
            aria-label="Jumlah baris per halaman"
            className="h-8 rounded-md border border-[#CBD5E1] bg-white px-2 text-xs font-medium text-[#0F172A] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]/20"
          >
            {PAGE_SIZE_OPTIONS.map((opt) => (
              <option key={String(opt.value)} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <span className="tabular-nums">
          {totalItems === 0
            ? `0 ${itemLabel}`
            : `Menampilkan ${formatNumber(start)}–${formatNumber(end)} dari ${formatNumber(totalItems)} ${itemLabel}`}
        </span>
      </div>

      {pageSize !== "all" && totalItems > 0 && (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-2.5"
            onClick={() => onPageChange(Math.max(1, safePage - 1))}
            disabled={safePage <= 1}
            aria-label="Halaman sebelumnya"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
            <span className="hidden sm:inline">Sebelumnya</span>
          </Button>
          <span className="min-w-[76px] text-center text-xs font-medium text-[#0F172A] tabular-nums">
            Hal {formatNumber(safePage)} / {formatNumber(totalPages)}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-2.5"
            onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
            disabled={safePage >= totalPages}
            aria-label="Halaman berikutnya"
          >
            <span className="hidden sm:inline">Berikutnya</span>
            <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
          </Button>
        </div>
      )}
    </div>
  );
}
