import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "d4n0y8dshd77z.cloudfront.net", pathname: "/**" },
      { protocol: "https", hostname: "olx.ba", pathname: "/**" },
      { protocol: "https", hostname: "**.olx.ba", pathname: "/**" },
      { protocol: "https", hostname: "www.kupujemprodajem.com", pathname: "/**" },
      { protocol: "https", hostname: "images.kupujemprodajem.com", pathname: "/**" },
      { protocol: "https", hostname: "**.kupujemprodajem.com", pathname: "/**" },
      { protocol: "https", hostname: "kpcdn.com", pathname: "/**" },
      { protocol: "https", hostname: "**.kpcdn.com", pathname: "/**" },
      { protocol: "https", hostname: "**.cloudfront.net", pathname: "/**" },
    ],
  },
};

export default nextConfig;
