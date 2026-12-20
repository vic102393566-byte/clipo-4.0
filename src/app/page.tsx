import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { HomePage } from "@/components/home/HomePage";
import { getSession } from "@/lib/session";
import { supportEmail, supportUrl } from "@/lib/support";

export const metadata: Metadata = {
  title: { absolute: "Clipo · Cortes curtos com IA a partir de vídeos longos" },
  description: "Envie o vídeo bruto e o Clipo encontra os melhores ganchos, corta, legenda, enquadra e publica seus cortes no TikTok, Reels e Shorts.",
  alternates: { canonical: "/" },
};

// Public: what the Clipo is, for visitors (and Google's OAuth review). Members go straight to the app.
export default async function Home() {
  if (await getSession()) redirect("/dashboard");
  return <HomePage supportUrl={supportUrl("Olá! Tenho uma dúvida sobre o Clipo.")} supportEmail={supportEmail()} />;
}
