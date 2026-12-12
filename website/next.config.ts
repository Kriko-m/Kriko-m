import type { NextConfig } from "next";

// Sta Supabase Storage toe als bron voor next/image.
const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : undefined;

const nextConfig: NextConfig = {
  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 2592000, // 30 dagen cache voor geoptimaliseerde afbeeldingen
    remotePatterns: supabaseHost
      ? [{ protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }]
      : [],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: '/shop',
        destination: '/webwinkel',
        permanent: true,
      },
      {
        source: '/shop/checkout',
        destination: '/webwinkel/afrekenen',
        permanent: true,
      },
      {
        source: '/shop/bevestiging',
        destination: '/webwinkel/bevestiging',
        permanent: true,
      },
      {
        source: '/portaal/webshop/stocks',
        destination: '/portaal/webshop/stock',
        permanent: false,
      },
      {
        source: '/portaal/algemene-info',
        destination: '/portaal/documenten',
        permanent: false,
      },
      {
        source: '/portaal/webshop/voorraad',
        destination: '/portaal/webshop/stock',
        permanent: false,
      },
    ]
  },
};

export default nextConfig;
