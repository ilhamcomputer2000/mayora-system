import * as React from "react";
import { cn } from "@/lib/utils";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "flex min-h-[80px] w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-[#0F172A] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]/20 focus-visible:border-[#0F172A] disabled:cursor-not-allowed disabled:bg-[#F1F5F9] disabled:text-[#475569]",
      className
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";
