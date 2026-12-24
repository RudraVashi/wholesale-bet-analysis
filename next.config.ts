import type { NextConfig } from "next";

/** Where a build goes. The phone app has two folders, so one is built while the other runs, and a test copy has its own (see scripts). */
const distDir = process.env.DESK_BUILD_DIR || ".next";

const nextConfig: NextConfig = {
  distDir,
  // Next adds a folder's type files to the settings it's given. These are only looked at, so the project's own stay as they are.
  ...(distDir === ".next" ? {} : { typescript: { tsconfigPath: "tsconfig.build.json" } }),
  // Allow local preview hosts (computer-use / cloud agent browsers)
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  // The dev badge sat on top of the phone's first tab. Errors still show.
  devIndicators: false,
};

export default nextConfig;
