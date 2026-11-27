import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  async rewrites() {
    // On Vercel / vercel dev, top-level vercel.json rewrites route /api/* to the backend service.
    // In standalone local dev (npm run dev + uvicorn on :8000), proxy /api/* to local FastAPI.
    if (process.env.VERCEL) {
      return [];
    }
    const localBackend = process.env.BACKEND_URL || "http://127.0.0.1:8000";
    return [
      {
        source: "/api/:path*",
        destination: `${localBackend.replace(/\/+$/, "")}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
