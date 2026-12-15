import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Instrument_Sans, Instrument_Serif, Spline_Sans_Mono } from "next/font/google";
import "./globals.css";
import { PwaRegister } from "@/components/pwa/InstallApp";

const display = Bricolage_Grotesque({
  subsets: ["latin", "latin-ext"],
  variable: "--ff-display",
  display: "swap",
  axes: ["opsz"],
});

const sans = Instrument_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--ff-sans",
  display: "swap",
});

const serif = Instrument_Serif({
  subsets: ["latin", "latin-ext"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--ff-serif",
  display: "swap",
});

const mono = Spline_Sans_Mono({
  subsets: ["latin"],
  variable: "--ff-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://clipo-delta.vercel.app"),
  title: {
    default: "Clipo — seu vídeo bruto vira cortes que viralizam",
    template: "%s · Clipo",
  },
  description:
    "Envie o vídeo bruto e o Clipo encontra os melhores ganchos, corta, legenda, reenquadra e mede o que funciona em cada rede.",
  applicationName: "Clipo",
  appleWebApp: { capable: true, title: "Clipo", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
  // Google Search Console: proof of ownership of the domain (public, not a secret)
  verification: { google: "J7mN6n4hCaaelFXIN6ozAW0pWPOse7ILIuOCN08oFNE" },
  // the manifest is linked by Next from src/app/manifest.ts; this is the legacy Apple/Android hint
  other: { "mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0e0c0b" },
    { media: "(prefers-color-scheme: light)", color: "#f3ede5" },
  ],
};

const themeScript = `(function(){try{var t=localStorage.getItem('clipo-theme');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;}}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${display.variable} ${sans.variable} ${serif.variable} ${mono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
