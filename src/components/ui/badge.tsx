import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]",
        sales: "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]",
        request: "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
        danger: "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
        success: "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]",
        dark: "border-[#0F172A] bg-[#0F172A] text-white",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant, className }))} {...props} />
  );
}
