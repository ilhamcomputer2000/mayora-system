"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { cn, normalizeSearch } from "@/lib/utils";

export function SearchableCombobox({
  value,
  onChange,
  options,
  placeholder = "Pilih atau cari...",
  searchPlaceholder = "Cari...",
  allowCreate = true,
  createLabelPrefix = "Gunakan nilai baru",
  emptyLabel = "Tidak ditemukan",
  className,
}: {
  value: string;
  onChange: (nextValue: string) => void;
  options: string[];
  placeholder?: string;
  searchPlaceholder?: string;
  allowCreate?: boolean;
  createLabelPrefix?: string;
  emptyLabel?: string;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => searchInputRef.current?.focus(), 0);

    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [open]);

  const filteredOptions = useMemo(() => {
    const needle = normalizeSearch(query);
    if (!needle) return options;
    return options.filter((opt) => normalizeSearch(opt).includes(needle));
  }, [options, query]);

  const trimmedQuery = query.trim().replace(/\s+/g, " ");
  const hasExactMatch = useMemo(() => {
    const needle = normalizeSearch(trimmedQuery);
    if (!needle) return false;
    return options.some((opt) => normalizeSearch(opt) === needle);
  }, [options, trimmedQuery]);

  function selectValue(next: string) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
          setQuery("");
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-[#CBD5E1] bg-white px-3 text-left text-sm transition-colors hover:border-[#94A3B8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]/20 focus-visible:border-[#0F172A] cursor-pointer",
          value ? "text-[#0F172A]" : "text-[#64748B]"
        )}
      >
        <span className="truncate">{value || placeholder}</span>
        <span className="flex shrink-0 items-center gap-1">
          {value && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Hapus pilihan"
              onClick={(e) => {
                e.stopPropagation();
                selectValue("");
              }}
              className="rounded p-0.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </span>
          )}
          <ChevronDown
            className={cn(
              "h-4 w-4 text-[#64748B] transition-transform duration-150",
              open && "rotate-180"
            )}
            strokeWidth={1.75}
          />
        </span>
      </button>

      {open && (
        <div
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setOpen(false);
            }
          }}
          className="absolute left-0 right-0 z-50 mt-1 overflow-hidden rounded-md border border-[#CBD5E1] bg-white shadow-sm"
        >
          <div className="relative border-b border-[#E2E8F0] p-2">
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
              strokeWidth={1.75}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (filteredOptions.length > 0 && !trimmedQuery) {
                    selectValue(filteredOptions[0]);
                  } else if (filteredOptions.length === 1) {
                    selectValue(filteredOptions[0]);
                  } else if (allowCreate && trimmedQuery && !hasExactMatch) {
                    selectValue(trimmedQuery);
                  }
                }
              }}
              placeholder={searchPlaceholder}
              className="h-8 w-full rounded border border-[#E2E8F0] bg-[#F8FAFC] pl-7 pr-7 text-xs text-[#0F172A] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:border-[#0F766E] focus-visible:bg-white"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Hapus pencarian"
                className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            )}
          </div>

          <ul
            role="listbox"
            className="max-h-48 overflow-y-auto py-1 text-sm"
          >
            {filteredOptions.map((opt) => {
              const selected = normalizeSearch(opt) === normalizeSearch(value);
              return (
                <li key={opt}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => selectValue(opt)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[#F1F5F9] cursor-pointer",
                      selected
                        ? "bg-[#F0FDFA] font-medium text-[#0F766E]"
                        : "text-[#0F172A]"
                    )}
                  >
                    <span className="truncate">{opt}</span>
                    {selected && (
                      <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    )}
                  </button>
                </li>
              );
            })}

            {allowCreate && trimmedQuery && !hasExactMatch && (
              <li className="border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => selectValue(trimmedQuery)}
                  className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs font-medium text-[#0F766E] hover:bg-[#F0FDFA] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  <span>{createLabelPrefix}: &ldquo;{trimmedQuery}&rdquo;</span>
                </button>
              </li>
            )}

            {filteredOptions.length === 0 && !(allowCreate && trimmedQuery) && (
              <li className="px-3 py-4 text-center text-xs text-[#64748B]">
                {emptyLabel}
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
