import type { NextConfig } from "next";

const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
];

const nextConfig: NextConfig = {
  devIndicators: false,
  outputFileTracingIncludes: {
    "/edokinrozvoz/**": ["./lib/edokin-guest/**/*"],
    "/api/send-delivery": ["./public/fonts/**/*"],
    "/api/generate-pdf": ["./public/fonts/**/*"],
    "/api/vodic-doklad": ["./public/fonts/**/*"],
    "/api/delivery/*/pdf": ["./public/fonts/**/*"],
    "/api/delivery/*/resend": ["./public/fonts/**/*"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
