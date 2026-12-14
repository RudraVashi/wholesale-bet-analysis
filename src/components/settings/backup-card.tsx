"use client";

import { Download, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { useStored, writeStored } from "@/lib/client/store";
import { makeBackup, parseBackup, type BackupSummary } from "@/lib/backup";
import { stamp } from "@/lib/format";

const LAST_KEY = "desk.backup.v1";

function currentBackup() {
  const raw: Record<string, string | null> = {};
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (k) raw[k] = window.localStorage.getItem(k);
  }
  return makeBackup(raw, new Date());
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const describe = (s: BackupSummary) =>
  [plural(s.bets, "bet"), plural(s.slipLegs, "slip leg"), plural(s.picks, "Pick of the Day record"), s.settings ? "your settings" : null]
    .filter(Boolean)
    .join(", ");

/** Download everything the desk keeps in this browser, or put a backup back. */
export function BackupCard() {
  const [last, setLast] = useStored<string | null>(LAST_KEY, null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  function save(prefix = "edge-desk-backup") {
    const b = currentBackup();
    download(`${prefix}-${b.exportedAt.slice(0, 10)}.json`, JSON.stringify(b, null, 2));
    setLast(b.exportedAt);
    return b;
  }

  async function restore(f: File) {
    setMsg(null);
    const parsed = parseBackup(await f.text());
    if (!parsed.ok) {
      setMsg({ ok: false, text: parsed.error });
      return;
    }
    const when = parsed.summary.exportedAt ? ` from ${stamp(parsed.summary.exportedAt)}` : "";
    const yes = window.confirm(
      `Restore the backup${when}?\n\nIt has ${describe(parsed.summary)}. They replace what's on this device now and sync to your other devices.\n\nA copy of your current data downloads first, in case you want it back.`,
    );
    if (!yes) return;
    save("edge-desk-before-restore");
    for (const [k, v] of Object.entries(parsed.backup.data)) writeStored(k, v);
    setMsg({ ok: true, text: `Restored ${describe(parsed.summary)}.` });
  }

  return (
    <Card>
      <CardHeader className="text-[13px] font-medium">Backup</CardHeader>
      <CardBody className="space-y-3 text-[12.5px]">
        <p className="text-[var(--fg-muted)]">
          Your ledger, slip, Pick of the Day record and settings live in this browser and sync through the desk on your PC. A backup file is a
          copy you keep yourself: clearing the browser or losing the PC won&apos;t take it with it.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => save()}>
            <Download size={13} /> Download backup
          </Button>
          <Button size="sm" variant="ghost" onClick={() => file.current?.click()}>
            <Upload size={13} /> Restore from a file
          </Button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void restore(f);
            }}
          />
          <span className="text-[11.5px] text-[var(--fg-dim)]">{last ? `Last backup ${stamp(last)}` : "No backup yet"}</span>
        </div>
        {msg ? (
          <p role="status" className={msg.ok ? "text-[var(--good-text)]" : "text-[var(--neg)]"}>
            {msg.text}
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}
