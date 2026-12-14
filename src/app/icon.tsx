import { appIcon } from "@/lib/server/app-icon";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return appIcon(32, 0.06);
}
