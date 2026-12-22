"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/client/copy";
import { cn } from "@/lib/utils";

/** How long it says what happened. */
const SAID_MS = 2_500;

/** Copies `text`, and says whether it did. `what`: what's copied, for a screen reader. */
export function CopyButton({ text, label, what, className }: { text: string; label: string; what?: string; className?: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (copied == null) return;
    const t = setTimeout(() => setCopied(null), SAID_MS);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Button variant="secondary" className={cn("h-10", className)} aria-label={copied == null ? what : undefined} onClick={async () => setCopied(await copyText(text))}>
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      <span aria-live="polite">{copied == null ? label : copied ? "Copied" : "Couldn't copy"}</span>
    </Button>
  );
}
