import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

try {
  process.loadEnvFile(fileURLToPath(new URL("../../.env", import.meta.url)));
} catch {
  // Hosts provide real environment variables instead of a file.
}

const api = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
const realtime = process.env.NEXT_PUBLIC_REALTIME_URL ?? "http://localhost:4000";
const dev = process.env.NODE_ENV !== "production";

const csp = [
  "default-src 'self'",
  // Next.js injects inline bootstrap scripts; dev mode additionally needs eval.
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${realtime} ${realtime.replace(/^http/, "ws")}${dev ? " ws:" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const config: NextConfig = {
  transpilePackages: ["@collabspace/shared"],
  env: { NEXT_PUBLIC_REALTIME_URL: realtime },
  poweredByHeader: false,
  devIndicators: false,
  rewrites: async () => [{ source: "/api/:path*", destination: `${api}/api/:path*` }],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "content-security-policy", value: csp },
        { key: "x-content-type-options", value: "nosniff" },
        { key: "referrer-policy", value: "no-referrer" },
        { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
  ],
};
export default config;
