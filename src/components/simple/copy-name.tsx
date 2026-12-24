"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { copyText } from "@/lib/client/copy";
import { cn } from "@/lib/utils";

/** How long it says what happened. */
const SAID_MS = 2_500;

/** A name that copies itself with a tap, for pasting in the search of an app no link fills picks in on. `as`: how that app writes it. */
export function CopyName({ name, as = name, className }: { name: string; as?: string; className?: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (copied == null) return;
    const t = setTimeout(() => setCopied(null), SAID_MS);
    return () => clearTimeout(t);
  }, [copied]);
  const Icon = copied ? Check : Copy;
  return (
    <button
      type="button"
      title={`Copy ${as}`}
      onClick={async () => setCopied(await copyText(as))}
      className={cn("-my-[11px] inline-flex min-h-11 max-w-full items-center gap-2 text-left hover:text-[var(--fg-strong)]", className)}
    >
      <span className="min-w-0">{name}</span>
      <Icon size={16} className={cn("shrink-0", copied ? "text-[var(--good)]" : "text-[var(--fg-muted)]")} aria-hidden />
      <span className={copied == null ? "sr-only" : "text-[14px] font-normal text-[var(--fg-muted)]"} aria-live="polite">
        {copied == null ? "Copy the name" : copied ? "Copied" : "Couldn't copy"}
      </span>
    </button>
  );
}
