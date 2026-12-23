import { ImageResponse } from "next/og";

/**
 * The desk's app icon, drawn in code so there are no image files to keep:
 * a rising price line with its last point marked, on the desk's dark panel.
 * `pad` shrinks the mark for "maskable" icons, which phones crop to a circle.
 */
export function appIcon(size: number, pad = 0.18): ImageResponse {
  const inner = size * (1 - pad * 2);
  const stroke = Math.max(2, Math.round(size / 14));
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#17191c" }}>
        <svg width={inner} height={inner} viewBox="0 0 100 100">
          <line x1="8" y1="88" x2="92" y2="88" stroke="#525a64" strokeWidth="4" />
          <polyline points="8,72 30,58 48,66 70,34 88,22" fill="none" stroke="#86b8a6" strokeWidth={(stroke / inner) * 100} strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="88" cy="22" r="9" fill="#eceef0" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
