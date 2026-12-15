import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  async rewrites() {
    // Limit this local proxy to the paired preview. Production deployments
    // can keep their existing public API host.
    return process.env.NEXT_PUBLIC_API_BASE_URL === "/avatar-api"
      ? [{ source: "/avatar-api/:path*", destination: "http://127.0.0.1:8173/:path*" }]
      : [];
  }
};

export default nextConfig;
