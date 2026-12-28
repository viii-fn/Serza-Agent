import type { NextConfig } from "next";

// Two supported ways to run the dashboard UI:
// 1. Next dev/prod server on port 3000 (`npm run dev`, `npm run build && npm start`):
//    `/api/*` is proxied via rewrites to the backend's loopback admin port (default 5097).
// 2. Static export for embedding in the single-file Serza binary (`npm run build:export`):
//    Emits pure static files into `frontend/out` that ASP.NET serves on port 5097,
//    same-origin with `/api/*`. Next.js does not allow `rewrites` with `output: "export"`.
const isStaticExport = process.env.NEXT_OUTPUT_EXPORT === "1";
const backendUrl = (process.env.BACKEND_URL ?? "http://127.0.0.1:5097").replace(/\/+$/, "");

const nextConfig: NextConfig = isStaticExport
  ? {
      reactStrictMode: true,
      output: "export",
      images: { unoptimized: true },
    }
  : {
      reactStrictMode: true,
      async rewrites() {
        return [
          {
            source: "/api/:path*",
            destination: `${backendUrl}/api/:path*`,
          },
        ];
      },
    };

export default nextConfig;
