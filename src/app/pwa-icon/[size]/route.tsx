import { appIcon } from "@/lib/server/app-icon";

const SIZES = new Set([192, 512]);

/** Home-screen icons for Android: /pwa-icon/192, /pwa-icon/512, and /pwa-icon/512-maskable. */
export async function GET(_req: Request, ctx: { params: Promise<{ size: string }> }) {
  const { size: raw } = await ctx.params;
  const maskable = raw.endsWith("-maskable");
  const size = Number(raw.replace("-maskable", ""));
  if (!SIZES.has(size)) return new Response("Not found", { status: 404 });
  const res = appIcon(size, maskable ? 0.26 : 0.16);
  res.headers.set("Cache-Control", "public, max-age=604800");
  return res;
}
