"use client";

import { useId, useState } from "react";
import { Segments } from "@/components/simple/parts";
import { FIELD } from "@/components/simple/payout-check";
import { Button } from "@/components/ui/button";
import type { SlipDesk } from "@/lib/client/slip-desk";
import { buildWords, sportName } from "@/lib/plain";

/** "Build best N", asked for the way a person would. */
export function BuildForMe({ desk, onBuilt }: { desk: SlipDesk; onBuilt: (said: string) => void }) {
  const [n, setN] = useState(3);
  const [league, setLeague] = useState("");
  const sport = useId();
  return (
    <div className="max-w-[440px] space-y-2.5">
      <Segments label="How many picks" value={n} onChange={setN} options={[2, 3, 4, 5, 6].map((k) => ({ value: k, text: k, name: `${k} picks` }))} />
      <label htmlFor={sport} className="sr-only">
        Sport
      </label>
      <select id={sport} value={league} onChange={(e) => setLeague(e.target.value)} className={`${FIELD} w-full`}>
        <option value="">All sports</option>
        {desk.leagues.map((l) => (
          <option key={l} value={l}>
            {sportName(l)}
          </option>
        ))}
      </select>
      <Button variant="secondary" size="mid" className="w-full" disabled={!desk.canBuild} onClick={() => onBuilt(buildWords(desk.build(n, league || null)))}>
        Build {n} picks
      </Button>
      {desk.slip.legs.length ? <p className="text-[14px] leading-5 text-[var(--fg-dim)]">It takes the likeliest picks the desk can judge, in place of what&apos;s on your slip. You can undo it.</p> : null}
    </div>
  );
}
