import type { MetadataRoute } from "next";

// Installable app (PWA). Icons: black background so the white clapper and play triangle never vanish
// (public/pwa, generated from public/brand/clipo-mark.png); "maskable" keeps the mark inside the safe
// zone of Android's round/squircle masks. Apple uses src/app/apple-icon.png.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "Clipo — cortes virais no automático",
    short_name: "Clipo",
    description: "Seu vídeo bruto vira cortes que viralizam: ganchos, legendas, enquadramento e métricas.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#0e0c0b",
    theme_color: "#0e0c0b",
    // tablets and computers rotate freely; phones follow the device
    orientation: "any",
    lang: "pt-BR",
    dir: "ltr",
    categories: ["productivity", "social", "video"],
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/pwa/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Novo projeto", url: "/criar", icons: [{ src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Projetos", url: "/projetos", icons: [{ src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
  };
}
