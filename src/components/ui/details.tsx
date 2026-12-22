"use client";

import { useState } from "react";

/**
 * Something that opens with a tap and is drawn the first time it does. With several hundred picks on a page,
 * drawing the closed ones too is what made it slow on a phone.
 */
export function Details({
  summary,
  open = false,
  className,
  children,
}: {
  /** The whole <summary>. */
  summary: React.ReactNode;
  open?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [opened, setOpened] = useState(open);
  return (
    <details
      className={className}
      open={open}
      onToggle={(e) => {
        if (e.currentTarget.open) setOpened(true);
      }}
    >
      {summary}
      {opened || open ? children : null}
    </details>
  );
}
