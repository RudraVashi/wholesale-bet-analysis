/** Runs once when the server starts, so the check before games goes on with no page open. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startPregame } = await import("@/lib/server/pregame");
  startPregame();
}
