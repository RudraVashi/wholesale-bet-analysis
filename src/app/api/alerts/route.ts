import { NextRequest, NextResponse } from "next/server";
import { alertStatus, renewTopic, sendTest, setAlerts } from "@/lib/server/alerts";
import { isSameOrigin } from "@/lib/server/same-origin";

const answer = async (extra: { problem?: string } = {}) => NextResponse.json({ ...(await alertStatus()), ...extra }, { headers: { "Cache-Control": "no-store" } });
const refuse = (code: string, message: string, status: number) => NextResponse.json({ error: { code, message } }, { status });

/** Alerts on the phone: whether they're on, the name to subscribe to, and what went out today. This app's own pages only: the name is what keeps them private. */
export async function GET(req: NextRequest) {
  return isSameOrigin(req) ? answer() : refuse("forbidden", "Cross-site request refused", 403);
}

/** `do`: "on", "off", "test" (sends one now) or "new" (another name). `problem` in the answer: why the test didn't go through. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return refuse("forbidden", "Cross-site request refused", 403);
  const { do: what } = (await req.json().catch(() => ({}))) as { do?: unknown };
  if (what === "on" || what === "off") await setAlerts(what === "on");
  else if (what === "new") await renewTopic();
  else if (what === "test") {
    const problem = await sendTest();
    return answer(problem ? { problem } : {});
  } else return refuse("bad_request", 'Send "on", "off", "test" or "new"', 400);
  return answer();
}
