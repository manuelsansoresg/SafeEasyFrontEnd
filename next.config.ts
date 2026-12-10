import type { NextConfig } from "next";

// Browser requests stay on the site origin. Server-side requests use the
// private FastAPI address and never bake that address into client assets.
const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || "/api";
const internalApiBaseUrl = process.env.API_INTERNAL_URL?.trim().replace(/\/+$/, "");

const isLoopbackPublicUrl = (value: string) =>
  /^https?:\/\/(?:localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(?::|\/|$)/i.test(value);

if (process.env.NODE_ENV === "production") {
  if (isLoopbackPublicUrl(apiBaseUrl) ||
      (process.env.NEXT_PUBLIC_WS_URL && isLoopbackPublicUrl(process.env.NEXT_PUBLIC_WS_URL.replace(/^ws/, "http")))) {
    throw new Error("Public API and WebSocket URLs cannot point to loopback in a production build");
  }
}

const isLocalhost = apiBaseUrl.includes("127.0.0.1") || apiBaseUrl.includes("localhost");
const isProd = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  trailingSlash: true,
  async headers() {
    const cspReportOnly = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'self'",
      "img-src 'self' data: blob: https://drooopy.com https://www.drooopy.com https://drooopy-storage.s3.us-east-1.amazonaws.com https://tile.openstreetmap.org",
      "media-src 'self' blob: https://drooopy.com https://www.drooopy.com https://drooopy-storage.s3.us-east-1.amazonaws.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://maps.googleapis.com https://www.googletagmanager.com https://sdk.mercadopago.com",
      `connect-src 'self' ${isProd ? "" : "http://127.0.0.1:8000 http://localhost:8000"} https://drooopy.com https://www.drooopy.com https://drooopy-storage.s3.us-east-1.amazonaws.com https://maps.googleapis.com https://*.googleapis.com https://*.mercadopago.com https://*.mercadopago.com.mx wss://drooopy.com wss://www.drooopy.com`,
      "frame-src 'self' https://*.mercadopago.com https://*.mercadopago.com.mx",
    ].join("; ");

    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=(self), payment=(self)",
      },
      { key: "Content-Security-Policy-Report-Only", value: cspReportOnly },
    ];

    if (isProd) {
      securityHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      });
    }

    return [
      {
        source: "/demos/:slug",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  env: {
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY:
      process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY,
    NEXT_PUBLIC_MP_PUBLIC_KEY:
      process.env.NEXT_PUBLIC_MP_PUBLIC_KEY || process.env.MP_PUBLIC_KEY || "",
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'drooopy.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'drooopy-storage.s3.us-east-1.amazonaws.com',
        port: '',
        pathname: '/**',
      },
      ...(isLocalhost ? [{
        protocol: 'http' as const,
        hostname: '127.0.0.1',
        port: '8000',
        pathname: '/**',
      }] : []),
    ],
  },
  async rewrites() {
    const targetBase = internalApiBaseUrl || apiBaseUrl;
    const apiBase = targetBase.endsWith("/api")
      ? targetBase.replace(/\/api$/, "")
      : targetBase;
    const backendDestination = apiBase.startsWith("/")
      ? "/api/:path*"
      : `${apiBase}/api/:path*`;
    const qrDestination = apiBase.startsWith("/")
      ? "/api/qr/:path*"
      : `${apiBase}/qr/:path*`;

    return [
      {
        source: '/api/backend/:path*',
        destination: backendDestination,
      },
      {
        source: '/qr/((?!me/):path*)',
        destination: qrDestination,
      },
    ];
  },
};

export default nextConfig;
