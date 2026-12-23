/**
 * Puts text on the clipboard. On the phone the desk is a plain http page, where browsers leave out the
 * clipboard they offer elsewhere, so there it's copied the old way. False when neither works.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyNow(text);
  }
}

/** The old way: selects the text and copies it. It's done when this returns, so a tap can open another app right after. */
export function copyNow(text: string): boolean {
  const el = document.createElement("textarea");
  el.value = text;
  el.readOnly = true;
  // Kept on screen and at a readable size: iPhones scroll to it or zoom in otherwise.
  el.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  document.body.append(el);
  el.select();
  el.setSelectionRange(0, text.length);
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    el.remove();
  }
}
