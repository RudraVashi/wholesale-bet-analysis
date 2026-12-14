import { appIcon } from "@/lib/server/app-icon";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** The home-screen icon on iPhone and iPad. */
export default function AppleIcon() {
  return appIcon(180, 0.14);
}
