"use client";

import { useEffect } from "react";

/** Goes to the address's #part once it's drawn: these pages load after the browser has already looked for it. */
export function useHashTarget(ready: boolean): void {
  useEffect(() => {
    const id = ready ? window.location.hash.slice(1) : "";
    if (id) document.getElementById(id)?.scrollIntoView();
  }, [ready]);
}
