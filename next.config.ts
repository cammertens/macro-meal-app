import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Pin the project root so a stray package-lock.json in a parent folder
  // isn't mistaken for this app's workspace.
  outputFileTracingRoot: process.cwd(),
  // Let phones on the home Wi-Fi load the dev server (npm run dev).
  allowedDevOrigins: ["192.168.*.*"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
