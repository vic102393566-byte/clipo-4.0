import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { supportPhrase } from "@/lib/support";

export const metadata: Metadata = { title: "Termos de uso", alternates: { canonical: "/termos" } };

export default function TermsPage() {
  return (
    <LegalPage
      title="Termos de uso"
      updated="19 de dezembro de 2026"
      sections={[
        {
          h: "1. O serviço",
          p: [
            "O Clipo é uma ferramenta por assinatura que transforma vídeos longos em cortes curtos, com legendas, enquadramento e métricas de desempenho das redes sociais conectadas.",
            "O processamento de vídeo acontece no navegador do usuário. Apenas o áudio necessário para a transcrição é enviado, de forma temporária, ao provedor de transcrição.",
          ],
        },
        {
          h: "2. Seu conteúdo",
          p: [
            "Você declara ter os direitos sobre os vídeos que envia, incluindo imagem, voz e trilhas. Cortes de conteúdo de terceiros (por exemplo, podcasts) exigem autorização do titular.",
            "Você é responsável pelo que publica nas redes sociais a partir dos cortes gerados.",
          ],
        },
        {
          h: "3. Assinatura e acesso",
          p: [
            "O acesso é liberado automaticamente para o e-mail usado na compra e mantido enquanto a assinatura estiver ativa. Em caso de atraso, há um período de carência de 3 dias.",
            "Reembolsos dentro dos 7 dias de garantia encerram o acesso. A franquia mensal de horas de vídeo não é cumulativa.",
          ],
        },
        {
          h: "4. Integrações",
          p: [
            "Ao conectar uma rede social, você autoriza o Clipo a ler os dados da conta descritos na Política de privacidade (https://clipo-4-0.vercel.app/privacidade) e, quando você pedir, publicar em seu nome. Você pode desconectar a qualquer momento.",
            "YouTube: o Clipo usa os Serviços de API do YouTube. Ao usar o Clipo para conectar seu canal ou publicar no YouTube, você concorda em cumprir os Termos de Serviço do YouTube (https://www.youtube.com/t/terms). A Política de Privacidade do Google (https://policies.google.com/privacy) também se aplica aos dados tratados pelo Google.",
            "Você continua responsável pelo que é publicado e por respeitar as regras de cada rede (por exemplo, direitos autorais e a indicação de conteúdo para crianças no YouTube).",
          ],
        },
        {
          h: "5. Teste grátis",
          p: ["O teste grátis dura 24 horas, não pede cartão e pode ser usado uma vez por pessoa e por aparelho. Ao final, o acesso continua apenas com uma assinatura."],
        },
        {
          h: "6. Privacidade e contato",
          p: [`O tratamento dos seus dados está descrito na Política de privacidade (https://clipo-4-0.vercel.app/privacidade). Dúvidas, suporte e pedidos sobre estes termos: ${supportPhrase()}.`],
        },
      ]}
    />
  );
}
