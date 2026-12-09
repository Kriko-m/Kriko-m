import type { Metadata, Viewport } from "next";
import { Outfit, Nunito, Rubik_Dirt } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import "@fortawesome/fontawesome-free/css/all.min.css";
import ThemeSynchronizer from "@/components/ThemeSynchronizer";
import RouteProgressBar from "@/components/RouteProgressBar";

// Zelf-gehoste fonts (next/font) i.p.v. de Google Fonts CDN — sneller en
// GDPR-vriendelijk (geen verbinding met Google bij paginabezoek).
const outfit = Outfit({ subsets: ["latin"], variable: "--font-outfit", display: "swap" });
const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito", display: "swap" });
const rubikDirt = Rubik_Dirt({ subsets: ["latin"], weight: "400", variable: "--font-londrina", display: "swap" });

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.kriko-m.be";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#650B19",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Kriko-m",
    template: "%s | Kriko-m",
  },
  description: "Kriko-m uit Sint-Niklaas — info over de takken, kalender, Kriko Echo, verhuur en de webshop.",
  openGraph: {
    title: "Kriko-m",
    description: "Kriko-m uit Sint-Niklaas — takken, kalender, Kriko Echo, verhuur en webshop.",
    url: SITE_URL,
    siteName: "Kriko-m",
    locale: "nl_BE",
    type: "website",
    images: [{ url: "/images/logo-finaal.png", width: 512, height: 512, alt: "Kriko-m" }],
  },
  twitter: {
    card: "summary",
    title: "Kriko-m",
    description: "Kriko-m uit Sint-Niklaas.",
    images: ["/images/logo-finaal.png"],
  },
  verification: {
    google: "VRKRv6yqB3HGOcwJnIw4isZW0Xx-qPiq-GRsUqDtTm8",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="nl" className={`${outfit.variable} ${nunito.variable} ${rubikDirt.variable}`} suppressHydrationWarning>
      <head>
        <link rel="icon" type="image/png" href="/images/logo-finaal.png" />
        <link rel="apple-touch-icon" href="/images/apple-touch-icon.png" />
      </head>
      <body suppressHydrationWarning>
        <ThemeSynchronizer />
        <RouteProgressBar />
        {children}
        <Analytics />
      </body>
    </html>
  );
}
