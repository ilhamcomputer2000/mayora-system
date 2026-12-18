"use client";

import { ExternalLink } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface ImagePreviewTarget {
  src: string;
  title: string;
  subtitle?: string;
  openInNewTabUrl?: string;
}

export function ImagePreviewDialog({
  target,
  onClose,
}: {
  target: ImagePreviewTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        {target && (
          <>
            <DialogHeader>
              <DialogTitle>{target.title}</DialogTitle>
              {target.subtitle && (
                <DialogDescription className="font-mono text-xs tabular-nums">
                  {target.subtitle}
                </DialogDescription>
              )}
            </DialogHeader>

            <div className="overflow-hidden rounded-md border border-[#E2E8F0] bg-[#F8FAFC]">
              <img
                src={target.src}
                alt={target.title}
                className="mx-auto max-h-[70vh] w-full object-contain"
              />
            </div>

            {target.openInNewTabUrl && (
              <div className="mt-3 flex justify-end">
                <a
                  href={target.openInNewTabUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9]"
                >
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Buka Ukuran Penuh
                </a>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
