import type { NextConfig } from "next";

// The NestJS API. Server Components call it directly; the browser goes through
// the /api rewrite below, so it is same-origin and needs no CORS.
const apiUrl = process.env.API_URL ?? "http://localhost:3000";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }];
  },
};

export default nextConfig;
