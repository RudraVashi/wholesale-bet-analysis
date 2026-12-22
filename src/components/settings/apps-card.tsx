"use client";

import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { APP_IDS, APPS } from "@/lib/apps";
import { useSettings } from "@/lib/client/desk";

/** Settings card, in both views: which pick'em apps you use, so the desk only brings up those. */
export function AppsCard() {
  const { settings, update } = useSettings();
  const { apps } = settings;
  return (
    <Card id="apps" className="scroll-mt-20">
      <CardHeader className="text-[16px] font-semibold">Apps you use</CardHeader>
      <CardBody className="space-y-3 text-[14px] leading-relaxed text-[var(--fg-muted)]">
        <p>The desk checks these for good picks too, and alerts you about them. Leave out any that aren&apos;t open to you where you live.</p>
        <ul className="space-y-1">
          <li>
            <label className="flex items-start gap-2.5 py-1">
              <input type="checkbox" checked disabled className="mt-1 h-4 w-4 shrink-0" />
              <span>
                <span className="font-medium text-[var(--fg)]">PrizePicks</span>, always
              </span>
            </label>
          </li>
          {APP_IDS.map((app) => (
            <li key={app}>
              <label className="flex cursor-pointer items-start gap-2.5 py-1">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 shrink-0"
                  checked={apps.includes(app)}
                  onChange={(e) => update({ apps: APP_IDS.filter((a) => (a === app ? e.target.checked : apps.includes(a))) })}
                />
                <span>
                  <span className="font-medium text-[var(--fg)]">{APPS[app].name}</span>: {APPS[app].pays}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
