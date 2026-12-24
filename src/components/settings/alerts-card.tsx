"use client";

import { BellRing, Check, Copy } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status";
import { ALERT_HOURS, type AlertStatus } from "@/lib/alerts";
import { copyText } from "@/lib/client/copy";
import { timeOfDay } from "@/lib/format";
import { RESULT_HOURS } from "@/lib/result-alerts";

type Answer = AlertStatus & { problem?: string };

/** How the alerts stand (free to ask), and the buttons that change it. */
function useAlerts() {
  const [status, setStatus] = useState<Answer | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const ask = useCallback(async (what?: string): Promise<Answer | null> => {
    if (what) setBusy(true);
    try {
      const res = await fetch("/api/alerts", what ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ do: what }) } : { cache: "no-store" });
      setFailed(!res.ok);
      if (!res.ok) return null;
      const got = (await res.json()) as Answer;
      setStatus(got);
      return got;
    } catch {
      setFailed(true);
      return null;
    } finally {
      if (what) setBusy(false);
    }
  }, []);
  useEffect(() => {
    void ask();
    const t = setInterval(() => void ask(), 60_000);
    return () => clearInterval(t);
  }, [ask]);
  return { status, failed, busy, ask };
}

const hour = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;

/** Settings card, in both views: alerts on your phone when there's something to play. */
export function AlertsCard() {
  const { status: s, failed, busy, ask } = useAlerts();
  const [copied, setCopied] = useState<boolean | null>(null);
  const [test, setTest] = useState<string | null>(null);
  const [renewing, setRenewing] = useState(false);
  const id = useId();
  const last = s?.sent.at(-1);

  const send = async () => {
    setTest(null);
    const got = await ask("test");
    setTest(!got ? "Couldn't reach the desk's server." : got.problem ? `It didn't go through: ${got.problem}.` : "Sent. It should be on your phone within a few seconds. If it isn't, check the name in ntfy, letter by letter.");
  };

  return (
    <Card id="alerts" className="scroll-mt-20">
      <CardHeader className="flex items-center justify-between card-title">
        <span>Alerts on your phone</span>
        <StatusPill {...(!s ? { state: "unknown", label: "Checking" } : s.on ? { state: "fresh", label: "On" } : { state: "unknown", label: "Off" })} />
      </CardHeader>
      <CardBody className="space-y-3 text-[14px] leading-relaxed text-[var(--fg-muted)]">
        <p>
          Good numbers can be gone in minutes. With this on, your phone tells you when the desk finds something you can play as it is: an entry, or a discount with a pick to
          put next to it. Some days there&apos;s nothing, and then it stays quiet. When you&apos;ve tapped “I played it” on an entry, it also tells you how it did once the games
          are over.
        </p>
        {s?.on && s.topic ? (
          <>
            <ol className="list-decimal space-y-2 pl-5 marker:text-[var(--fg-dim)]">
              <li>
                Get the free <span className="font-medium text-[var(--fg)]">ntfy</span> app, open it and tap +.
              </li>
              <li>
                <label htmlFor={id}>Enter this as the topic, exactly, and subscribe:</label>
                <span className="mt-1.5 flex flex-wrap items-center gap-2">
                  <input
                    id={id}
                    readOnly
                    value={s.topic}
                    onFocus={(e) => e.currentTarget.select()}
                    className="num h-10 w-[15.5rem] max-w-full rounded-lg bg-[var(--panel-3)] px-3 text-[16px] text-[var(--fg)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                  />
                  <Button variant="secondary" className="h-10" onClick={async () => setCopied(await copyText(s.topic!))}>
                    {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {copied ? "Copied" : "Copy"}
                  </Button>
                </span>
                {copied === false ? <span className="mt-1 block text-[13px]">Your browser didn&apos;t allow that. Press and hold the name to copy it.</span> : null}
              </li>
              <li>If it asks to send you notifications, allow it. Then send yourself a test.</li>
            </ol>
            <div className="flex flex-wrap items-center gap-2">
              <Button className="h-10" disabled={busy} onClick={() => void send()}>
                <BellRing size={16} aria-hidden /> Send a test
              </Button>
              <Button variant="secondary" className="h-10" disabled={busy} onClick={() => void ask("off")}>
                Turn off
              </Button>
            </div>
            {test ? (
              <p className="text-[var(--fg)]" role="status">
                {test}
              </p>
            ) : null}
            <p className="text-[13px]">
              {s.sent.length ? `${s.sent.length} sent today, the last at ${timeOfDay(last!.at)}: ${last!.title}.` : "None sent today."}
              {s.failed ? ` One at ${timeOfDay(s.failed.at)} didn't go through: ${s.failed.why}.` : ""}
            </p>
            <p className="text-[13px] text-[var(--fg-dim)]">
              Sent between {hour(ALERT_HOURS.from)} and {hour(ALERT_HOURS.to)}, results until {hour(RESULT_HOURS.to - 24)}, while the PC is on and the desk is running. They go through
              ntfy&apos;s servers and say the picks and how they did, nothing about you or your money. Anyone who knows the topic can read them, so keep it to yourself.{" "}
              {renewing ? (
                <>
                  A new one stops the old one, and you&apos;d subscribe again.{" "}
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => {
                      setRenewing(false);
                      setCopied(null);
                      setTest(null);
                      void ask("new");
                    }}
                  >
                    Make it
                  </button>{" "}
                  or{" "}
                  <button type="button" className="link" onClick={() => setRenewing(false)}>
                    keep this one
                  </button>
                </>
              ) : (
                <button type="button" className="link" onClick={() => setRenewing(true)}>
                  Use a new one
                </button>
              )}
            </p>
          </>
        ) : (
          <Button className="h-10" disabled={!s || busy} onClick={() => void ask("on")}>
            <BellRing size={16} aria-hidden /> Turn on alerts
          </Button>
        )}
        {failed ? <p className="text-[var(--fg)]">Couldn&apos;t reach the desk&apos;s server.</p> : null}
      </CardBody>
    </Card>
  );
}
